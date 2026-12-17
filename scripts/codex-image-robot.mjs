#!/usr/bin/env node
// Robo de imagens: pega produtos pendentes do app, gera as 4 imagens de
// marketplace no Codex (image_gen) e devolve cada uma pro app (Supabase Storage).
// Roda na maquina do cliente (onde o Codex CLI esta logado).
//
// Pre-requisitos: Codex CLI instalado e logado (`codex login`).
//
// Como obter o token: logado no app, abra no navegador
//   {BASE_URL}/api/images/robot-token
// (precisa de um projeto selecionado) e copie o campo "token".
//
// Uso (uma rodada):
//   node scripts/codex-image-robot.mjs --base-url https://... --token <t> [--limit 1] [--dry]
//
// Uso (modo vigia - fica rodando e pega sozinho o que confirmarem):
//   node scripts/codex-image-robot.mjs --base-url https://... --token <t> --watch [--interval 30]
//
// Ou via env: ROBOT_BASE_URL e ROBOT_TOKEN.
//
// Opcoes:
//   --base-url   URL do app (sem barra no fim)
//   --token      token do robo (de /api/images/robot-token)
//   --limit      processa no maximo N produtos por ciclo (0 = todos; padrao 0)
//   --watch      fica rodando e checa a fila periodicamente
//   --interval   segundos entre as checagens no modo vigia (padrao 30)
//   --dry        lista os pendentes e nao gera nada
//   --roles      filtra por papel: photographic (so 1/4) | text | vazio (os 4)
//   --local-dir  salva as imagens geradas NUMA PASTA LOCAL (uma subpasta por SKU)
//                em vez de enviar pro app - usado quando o Storage do Supabase
//                esta fora do ar. Nao marca nada como pronto no banco (o app
//                continua achando o slot pendente); rodar de novo so regenera o
//                que ainda nao existe na pasta (checagem por arquivo, nao pelo app).

import { buildImageEditContext, imageCorrectionText, buildImageGenerationContext } from "./image-edit-context.mjs";
import { writeFileSync, readFileSync, mkdtempSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { release, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { uploadWithRetry, imageSetFor, buildPrompt, buildReferenceStylePrompt, buildIdeaPhotoPrompt, isolateCodexHome, codexHomeMode, runCodexImage, runCodexImageAsync, readCodexAccountIdentity, resolveCodexBin, codexInvocation, compareCodexVersions, CODEX_MIN_VERSION } from "./codex-image-lib.mjs";

import { robotImageJobs, furnitureReferenceUrls, productReferenceLimit, furnitureStyleReferenceUrl, codexModelFor, furnitureToolReferenceInstructions } from "./furniture-image-runtime.mjs";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) { out[key] = true; }
      else { out[key] = next; i++; }
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const baseUrl = String(args["base-url"] || process.env.ROBOT_BASE_URL || "").replace(/\/+$/, "");
const token = String(args.token || process.env.ROBOT_TOKEN || "");
const limit = Number(args.limit || 0);
const watch = Boolean(args.watch);
const interval = Math.max(5, Number(args.interval || 30));
const dry = Boolean(args.dry);
const roles = String(args.roles || ""); // ex.: "photographic" (recomendado para o robo local)
const localDir = args["local-dir"] ? String(args["local-dir"]) : "";

if (!baseUrl || !token) {
  console.error("ERRO: informe --base-url e --token (ou ROBOT_BASE_URL/ROBOT_TOKEN no ambiente).");
  console.error("Token: logado no app, abra {BASE_URL}/api/images/robot-token e copie o campo token.");
  process.exit(1);
}

// CODEX_HOME so deste robo, derivado do token (que e por projeto): sem isso dois
// robos no mesmo PC dividem ~/.codex/generated_images e um leva o PNG do outro -
// incidente 2026-08-31, 11 pares de produtos de clientes diferentes trocados.
// Sem symlink (Windows comum) o robo usa o perfil normal e separa o PNG pelo
// session id - ver isolateCodexHome.
let codexVersionCache; // usado por codexVersion() (definida mais abaixo)
const codexHome = isolateCodexHome(token);
console.log(`Pasta do Codex deste robo: ${codexHome} (${codexHomeMode() === "isolado" ? "isolada, login ligado ao do Codex" : "mesma do Codex interativo"})`);
console.log(`Conta do Codex usada pelo robo: ${readCodexAccountIdentity()?.email || "indisponivel"}`);
// Versao do Codex que o robo vai usar (o mais novo instalado no PC). Antigo
// demais nao conhece o modelo do robo e falha com HTTP 400 (2026-12-03).
{
  const v = codexVersion();
  console.log(`Codex usado pelo robo: ${resolveCodexBin()} (${v || "versao desconhecida"})`);
  if (v && compareCodexVersions(v, CODEX_MIN_VERSION) < 0) {
    console.error("\n========================================================");
    console.error(`ATENCAO: este Codex (${v}) e antigo. O robo precisa do ${CODEX_MIN_VERSION} ou mais novo.`);
    console.error("Feche o robo, rode no Prompt de Comando:  npm install -g @openai/codex@latest");
    console.error("e abra o robo de novo.");
    console.error("========================================================\n");
  }
}

if (localDir) {
  mkdirSync(localDir, { recursive: true });
  console.log(`Modo local ligado: as imagens vao pra "${localDir}" (uma pasta por SKU), sem subir pro app.`);
}

// Nome de pasta seguro no filesystem (SKU pode ter barra/espaco/acento).
function sanitizeForPath(value) {
  return String(value || "sem-sku").trim().replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80) || "sem-sku";
}

function localSlotPath(product, slotKey) {
  const folder = join(localDir, sanitizeForPath(product.sku || product.id));
  return join(folder, `${slotKey}.png`);
}

const q = `token=${encodeURIComponent(token)}`;
const tmp = mkdtempSync(join(tmpdir(), "codex-robot-"));
// Conta falhas por slot na sessao, para nao ficar tentando pra sempre um slot quebrado.
const failCounts = new Map();
const MAX_SLOT_FAILS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleTimeString();

// Libera a reivindicacao de um slot (ex.: a geracao falhou), pra nao ficar travado
// em "generating" no app. Preserva a foto e só libera a geração identificada.
async function releaseSlot(productId, slot, generationId) {
  try {
    await fetch(`${baseUrl}/api/images/claim?${q}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId, slot, release: true, generationId }),
    });
  } catch { /* ignora */ }
}

// Baixa UMA foto de referencia (com cabecalhos de navegador: muitos sites e o ML
// dao 403 sem eles). Devolve o caminho local ou null em caso de falha.
async function downloadRef(url, dest) {
  try {
    let referer = "";
    try { referer = new URL(url).origin + "/"; } catch { /* url invalida */ }
    const imgRes = await fetch(url, {
      headers: {
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
        ...(referer ? { referer } : {})
      }
    });
    if (!imgRes.ok) throw new Error(`HTTP ${imgRes.status}`);
    writeFileSync(dest, Buffer.from(await imgRes.arrayBuffer()));
    return dest;
  } catch (e) {
    console.error(`    (foto ignorada: ${e.message})`);
    return null;
  }
}

// Consulta a versão do slot enquanto o Codex trabalha; cancelar ou substituir
// a referência encerra o subprocesso sem mexer na geração nova.
async function generateCancellableReference(productId, slot, claimToken, options) {
  const controller = new AbortController();
  let checking = false;
  async function check() {
    if (checking || controller.signal.aborted) return;
    checking = true;
    try {
      const response = await fetch(`${baseUrl}/api/images/claim?${q}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, slot, claimToken, check: true }), signal: AbortSignal.timeout(5000),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.ok && result.active === false) controller.abort();
    } catch { /* Uma falha transitória de rede não cancela o trabalho. */ }
    finally { checking = false; }
  }
  await check();
  const timer = setInterval(() => void check(), 2000);
  try { return await runCodexImageAsync(options, { signal: controller.signal }); }
  finally { clearInterval(timer); }
}

// Pede ao app a DIRECAO DE ARTE do produto (1 brief visual que as 4 imagens
// compartilham). O app gera com IA e cacheia; aqui so consumimos. Falha -> null
// (o robo gera no modo antigo, sem brief).
async function fetchArtDirection(productId) {
  try {
    const res = await fetch(`${baseUrl}/api/images/art-direction?${q}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok && json.artDirection) {
      console.log(`    direcao de arte ${json.cached ? "(cache)" : "(gerada)"}: ${json.artDirection?.cor_destaque?.nome || "ok"} / ${json.artDirection?.tema_mundo || ""}`.slice(0, 120));
      return { artDirection: json.artDirection, refsPorSlot: json.refsPorSlot || null };
    }
    console.error(`    (sem direcao de arte: ${json.error || res.status} - gerando no modo antigo)`);
  } catch (e) {
    console.error(`    (direcao de arte falhou: ${e.message} - gerando no modo antigo)`);
  }
  return { artDirection: null, refsPorSlot: null };
}

// Pede ao app o BRIEF DE COMPOSICAO da foto de referencia de estilo de um slot 5/6.
// Uma IA de texto no servidor LE a foto e descreve so o layout dela - a foto em si
// nunca chega ao Codex, entao nao ha como copiar a marca da referencia. Falha ->
// null, e o slot e pulado (gerar sem o estilo seria so mais um card generico).
async function fetchStyleBrief(productId, slot) {
  try {
    const res = await fetch(`${baseUrl}/api/images/style-brief?${q}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId, slot }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.ok && json.styleBrief) {
      const tipo = json.tipo === "foto" ? "foto" : "arte";
      const origem = tipo === "foto" ? "ideia aceita" : `estilo da referencia ${json.cached ? "(cache)" : "(extraido)"}`;
      console.log(`    ${origem}: ${String(json.styleBrief).slice(0, 90)}...`);
      return { styleBrief: json.styleBrief, tipo, fotoBaseUrl: json.fotoBaseUrl || null };
    }
    console.error(`    (sem brief de estilo: ${json.error || res.status})`);
  } catch (e) {
    console.error(`    (brief de estilo falhou: ${e.message})`);
  }
  return null;
}

// Avisa o app que a IA foi BLOQUEADA pra este produto (politica de conteudo).
// O app decide o que fazer: no PRIMEIRO bloqueio liga o modo "sem estampa" e
// devolve retry=true (o produto volta no proximo poll, pra gerar a peca com a
// area da estampa lisa); se ja estava sem estampa, pausa e mostra "use suas
// proprias fotos". Devolve true quando vale tentar de novo.
async function reportBlocked(productId, reason, slot, generationId) {
  try {
    const r = await fetch(`${baseUrl}/api/images/report-block?${q}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId, reason, slot, generationId }),
    });
    const j = await r.json().catch(() => ({}));
    return Boolean(j?.retry);
  } catch { return false; }
}

// Manda ao app o MOTIVO de cada falha (antes so aparecia no terminal do
// operador). Sem login, token ou prompt: o servidor ainda limpa o texto.
// Aparece em /usage?tab=erros. Nunca derruba o robo se o envio falhar.
function codexVersion() {
  if (codexVersionCache !== undefined) return codexVersionCache;
  try {
    const inv = codexInvocation(resolveCodexBin(), ["--version"]);
    codexVersionCache = spawnSync(inv.command, inv.args, { encoding: "utf8", timeout: 5000 }).stdout?.trim() || null;
  } catch { codexVersionCache = null; }
  return codexVersionCache;
}
const robotVersion = (() => {
  // O abridor grava os arquivos direto em .atualizacoes/<hash>/.
  const aqui = dirname(fileURLToPath(import.meta.url));
  const pasta = [basename(aqui), basename(dirname(aqui))].find((n) => /^[a-f0-9]{64}$/.test(n));
  return pasta ? pasta.slice(0, 12) : "local";
})();
async function reportRobotError({ fase, productId = null, slot = null, error, detail = "", model = process.env.CODEX_MODEL || null }) {
  try {
    await fetch(`${baseUrl}/api/images/robot-error?${q}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        fase, productId, slot,
        error: [error, detail].filter(Boolean).join("\n"),
        model,
        codexVersion: codexVersion(),
        platform: `${process.platform} ${release()} node ${process.versions.node}`,
        profileMode: codexHomeMode(),
        robotVersion,
        codexAccountEmail: readCodexAccountIdentity()?.email || null,
      }),
    });
  } catch { /* sem rede: o terminal ja mostrou o erro */ }
}

// Registra a cota/tokens logo depois de cada execucao do Codex, sem depender do
// upload: a imagem pode ser salva localmente ou a tentativa pode falhar.
async function reportCodexUsage(productId, slot, gen) {
  try {
    const r = await fetch(`${baseUrl}/api/images/usage?${q}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId,
        slot,
        generatedImage: Boolean(gen.ok),
        tokens: gen.usage?.tokens || null,
        rateLimits: gen.usage?.rateLimits || null,
        codexAccountEmail: readCodexAccountIdentity()?.email || null,
      }),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      console.error(`    (nao foi possivel registrar o uso do Codex: ${j.error || r.status})`);
    }
  } catch (e) {
    console.error(`    (nao foi possivel enviar o uso do Codex: ${e.message})`);
  }
}

// Gera os slots faltantes de um produto e devolve cada um pro app.
async function processProduct(product, imageSet) {
  // Conjunto do projeto: vem de /api/images/pending (Task 2). Desconhecido/ausente
  // cai no padrao dentro do proprio imageSetFor - sem buscar no banco aqui.
  const conjunto = imageSetFor(imageSet);
  const codexModel = codexModelFor(process.env.CODEX_MODEL);
  console.log(`  Modelo Codex: ${codexModel}`);
  console.log(`\n[${stamp()}] Produto: ${product.title} (${product.id})`);

  // Móveis leva até seis fotos reais selecionadas; conjuntos antigos mantêm três.
  // CODEX_REFS permite reduzir a seleção, sem cortar referências de uma correção.
  const codexRefLimit = productReferenceLimit(imageSet, process.env.CODEX_REFS);
  const allUrls = Array.isArray(product.refImageUrls) && product.refImageUrls.length
    ? product.refImageUrls
    : [product.refImageUrl].filter(Boolean);

  // Download sob demanda, cacheado por URL: cada slot pede a sua lista (refsParaSlot)
  // e a mesma foto costuma servir a mais de um slot - baixar uma vez so.
  const baixadas = new Map();
  async function baixar(url, ordem) {
    if (baixadas.has(url)) return baixadas.get(url);
    const p = await downloadRef(url, join(tmp, `${product.id}-ref-${ordem}.img`));
    baixadas.set(url, p);
    return p;
  }
  // Devolve paths E as urls que REALMENTE baixaram, na mesma ordem: quem grava a
  // auditoria (refImageUrl) precisa da url que virou arquivo, nao da que foi pedida.
  async function baixarLista(urls) {
    const paths = [];
    const ok = [];
    for (let i = 0; i < urls.length; i++) {
      const p = await baixar(urls[i], baixadas.size);
      if (p) { paths.push(p); ok.push(urls[i]); }
    }
    return { paths, urls: ok };
  }

  const refsPadrao = await baixarLista(allUrls.slice(0, codexRefLimit));
  if (!refsPadrao.paths.length) {
    console.error(`  ✗ falha ao baixar a(s) foto(s) de referencia - pulando produto.`);
    return { ok: 0, fail: 0 };
  }
  console.log(`  (${refsPadrao.paths.length} foto(s) de referencia)`);

  const wantedKeys = Array.isArray(product.slots) && product.slots.length ? product.slots : conjunto.map((i) => i.key);

  // Slots EXTRAS 5/6 ("imagem por referencia"): nao estao no conjunto, que e o
  // catalogo FIXO dos 4 slots de todo produto. Cada um vem do app ja resolvido -
  // por FOTO de estilo (product.styleReferences) ou por IDEIA aceita pelo operador
  // (product.ideaSlots, lib/foto-ideas.ts) - e vira uma entrada propria aqui.
  // `usaBrief` e o que faz o loop pedir o texto ao /style-brief la embaixo; os dois
  // casos passam por la, o que muda e o prompt que o texto vai alimentar.
  const styleRefs = product.styleReferences && typeof product.styleReferences === "object" ? product.styleReferences : {};
  const ideaSlots = Array.isArray(product.ideaSlots) ? product.ideaSlots : [];
  const REF_LABELS = { "5-referencia-1": "Referência 1", "6-referencia-2": "Referência 2" };
  const catalogo = [
    ...conjunto,
    ...Object.keys(styleRefs).map((key) => ({ key, label: REF_LABELS[key] || key, usaBrief: true })),
    ...ideaSlots.map((key) => ({ key, label: REF_LABELS[key] || key, usaBrief: true })),
  ];
  let wanted = robotImageJobs(catalogo, wantedKeys, imageSet)
    .filter((i) => (failCounts.get(`${product.id}:${i.key}`) || 0) < MAX_SLOT_FAILS);
  if (localDir) {
    // Ja existe na pasta local -> nao gera de novo (o app nao sabe que ja fizemos,
    // entao a checagem de "ja pronto" e por arquivo, nao pelo /pending).
    const before = wanted.length;
    wanted = wanted.filter((i) => !existsSync(localSlotPath(product, i.key)));
    if (wanted.length < before) console.log(`  (${before - wanted.length} slot(s) ja salvos localmente, pulando)`);
  }
  if (!wanted.length) {
    console.log("  (nada a gerar - slots ja prontos ou com falhas demais nesta sessao)");
    return { ok: 0, fail: 0 };
  }
  console.log(`  (${wanted.length} slot(s) a gerar)`);

  // Direcao de arte do conjunto (uma vez por produto; cacheada no app). So agora,
  // quando ja sabemos que ha slot a gerar.
  const { artDirection, refsPorSlot } = imageSet === "moveis"
    ? { artDirection: null, refsPorSlot: {} }
    : await fetchArtDirection(product.id);

  // Quantas fotos cada slot recebe. O 4-ambientada leva UMA so: a que o diretor
  // mapeou pro angulo dele. Mandar as 3 primeiras misturava angulos e nem sempre
  // incluia a foto escolhida - no 10534AZUL o diretor apontou a foto 4 e o robo
  // tinha baixado so 1-3, entao a ambientada saiu sem a referencia dela. O
  // 1-fundo-branco continua com ate CODEX_REFS: e a imagem que precisa ser mais
  // fiel em cor/textura, e ali ver o produto de varios lados ajuda.
  const REFS_POR_SLOT = { "4-ambientada": 1 };
  async function refsParaSlot(slotKey, hoverBaseUrl) {
    if (imageSet === "moveis") {
      const urls = furnitureReferenceUrls(slotKey, hoverBaseUrl);
      if (urls !== null) return baixarLista(urls);
    }
    const lista = refsPorSlot?.[slotKey];
    if (!Array.isArray(lista) || !lista.length) return refsPadrao; // sem brief: modo antigo
    const r = await baixarLista(lista.slice(0, REFS_POR_SLOT[slotKey] || codexRefLimit));
    return r.paths.length ? r : refsPadrao;
  }

  let ok = 0;
  let fail = 0;
  for (const img of wanted) {
    let claimToken;
    let claimJson;
    // Reivindica o slot: se outro robo ja pegou (ou ja foi gerado), pula.
    try {
      const claimRes = await fetch(`${baseUrl}/api/images/claim?${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, slot: img.key, imageEditVersion: 2, claimTokenVersion: 1 }),
      });
      claimJson = await claimRes.json().catch(() => ({}));
      claimToken = claimJson.claimToken;
      if (!claimJson.claimed) {
        console.log(`  - ${img.label} [${img.key}] pulado (${claimJson.reason || "indisponivel"})`);
        continue;
      }
    } catch (e) {
      console.error(`  - ${img.label} [${img.key}] claim falhou: ${e.message} - pulando.`);
      await reportRobotError({ fase: "claim", model: codexModel, productId: product.id, slot: img.key, error: `claim falhou: ${e.message}` });
      continue;
    }

    const correction = imageCorrectionText(claimJson.editImage || {});
    console.log(`  - ${img.label} [${img.key}] gerando...${correction ? ` (correcao: ${correction.slice(0, 60)})` : ""}`);
    const isFurnitureHover = imageSet === "moveis" && img.key === "2-moveis-ambientada";
    // O hover sempre nasce da capa fixada no claim. Reusar uma ambientada
    // rejeitada ou referências do fornecedor mudaria a câmera do par.
    const hoverCorrections = isFurnitureHover ? buildImageGenerationContext({ image: claimJson.editImage || {} }) : null;
    const edit = isFurnitureHover ? null : buildImageEditContext({ image: claimJson.editImage || {}, referenceUrls: allUrls });
    const generationContext = isFurnitureHover ? null : buildImageGenerationContext({ image: claimJson.editImage || {}, referenceUrls: allUrls });
    const requiredReferences = edit?.referenceUrls || (generationContext?.referenceUrls.length ? generationContext.referenceUrls : null);
    let refsDoSlot = requiredReferences ? await baixarLista(requiredReferences) : await refsParaSlot(img.key, claimJson.refImageUrl);
    if (!refsDoSlot.paths.length || (requiredReferences && refsDoSlot.urls.length !== requiredReferences.length)) {
      console.error("    ✗ Falha ao baixar uma referência obrigatória da edição; pedido preservado para nova tentativa.");
      await reportRobotError({ fase: "geracao", model: codexModel, productId: product.id, slot: img.key, error: "    ✗ Falha ao baixar uma referência obrigatória da edição; pedido preservado para nova tentativa.".trim() });
      await releaseSlot(product.id, img.key, claimJson.generationId);
      failCounts.set(`${product.id}:${img.key}`, (failCounts.get(`${product.id}:${img.key}`) || 0) + 1);
      fail++;
      continue;
    }

    // A guia fica separada das referências do produto, inclusive na auditoria.
    // Servidores antigos não enviam esse campo; uma guia anunciada que falhar
    // no download preserva o pedido para nova tentativa, sem gerar às cegas.
    const styleReferenceUrl = imageSet === "moveis"
      ? furnitureStyleReferenceUrl(img.key, product.furnitureStyleReferences)
      : null;
    const styleReferences = styleReferenceUrl ? await baixarLista([styleReferenceUrl]) : { paths: [], urls: [] };
    if (styleReferenceUrl && !styleReferences.paths.length) {
      console.error("    ✗ Falha ao baixar a guia visual de estilo; pedido preservado para nova tentativa.");
      await reportRobotError({ fase: "geracao", model: codexModel, productId: product.id, slot: img.key, error: "    ✗ Falha ao baixar a guia visual de estilo; pedido preservado para nova tentativa.".trim() });
      await releaseSlot(product.id, img.key, claimJson.generationId);
      failCounts.set(`${product.id}:${img.key}`, (failCounts.get(`${product.id}:${img.key}`) || 0) + 1);
      fail++;
      continue;
    }

    // Extras legados 5/6 recebem o estilo como TEXTO (fetchStyleBrief).
    // Guias gráficas de Móveis seguem o contrato separado acima.
    let prompt;
    if (edit) {
      prompt = edit.prompt;
      if (styleReferences.paths.length) {
        prompt += `\n\nImagem ${refsDoSlot.paths.length + 1} (última imagem anexada): GUIA VISUAL DE ESTILO, exclusivamente para paleta, hierarquia e composição nos pontos que a correção autoriza mudar. Preserve as instruções de edição da primeira imagem. A guia não é referência de geometria nem fonte de fatos; não copiar seu produto, componentes, nomes, medidas, marcas, logotipos, textos, estrelas ou avaliações.`;
      }
    } else if (img.usaBrief) {
      const brief = await fetchStyleBrief(product.id, img.key);
      if (!brief) {
        console.error(`    ✗ ${img.label}: sem o brief do slot - pulando o slot.`);
        await releaseSlot(product.id, img.key, claimJson.generationId);
        failCounts.set(`${product.id}:${img.key}`, (failCounts.get(`${product.id}:${img.key}`) || 0) + 1);
        fail++;
        continue;
      }
      // IDEIA ACEITA: a foto de referencia que sustenta a ideia vai PRIMEIRO pro
      // gerador, e as demais atras (contexto do produto). Sem isso o slot 5/6 caia
      // no refsPadrao - as primeiras fotos da lista - e o "macro no filete da foto 3"
      // saia de um detalhe que o gerador nunca viu. Se a foto base nao baixar, o slot
      // FALHA: gerar sem ela e exatamente o caso que inventa.
      if (brief.fotoBaseUrl && !requiredReferences) {
        const ordem = [brief.fotoBaseUrl, ...allUrls.filter((u) => u !== brief.fotoBaseUrl)].slice(0, codexRefLimit);
        const comBase = await baixarLista(ordem);
        if (comBase.urls[0] !== brief.fotoBaseUrl) {
          console.error(`    ✗ ${img.label}: nao consegui baixar a foto de referencia da ideia - pulando o slot.`);
          await releaseSlot(product.id, img.key, claimJson.generationId);
          failCounts.set(`${product.id}:${img.key}`, (failCounts.get(`${product.id}:${img.key}`) || 0) + 1);
          fail++;
          continue;
        }
        refsDoSlot = comBase;
      }
      const comum = { title: product.title, desc: product.desc, imageCount: refsDoSlot.paths.length, artDirection, correction };
      // "foto" = ideia aceita pelo operador (reenquadramento do produto real);
      // "arte" = composicao vinda de uma foto de referencia. Objetivos opostos,
      // prompts separados - ver scripts/image-prompt.mjs.
      prompt = brief.tipo === "foto"
        ? buildIdeaPhotoPrompt({ ideia: brief.styleBrief, fotoBaseNaPrimeira: Boolean(brief.fotoBaseUrl), ...comum })
        : buildReferenceStylePrompt({ styleBrief: brief.styleBrief, ...comum });
    } else {
      prompt = buildPrompt(img, { title: product.title, desc: product.desc, imageCount: refsDoSlot.paths.length, styleReferenceCount: styleReferences.paths.length, artDirection, correction, imageSet, plainPrint: Boolean(product.plainPrint), sensitiveLevel: Number(product.sensitiveLevel) || 0 });
    }
    if (!edit && generationContext) prompt = `${generationContext.prompt}\n\n${prompt}`;
    if (imageSet === "moveis") prompt += "\n\n" + furnitureToolReferenceInstructions({ editing: Boolean(edit), styleReferenceCount: styleReferences.paths.length });
    const attachments = [...refsDoSlot.paths, ...styleReferences.paths];
    const genStart = Date.now();
    const gen = img.usaBrief
      ? await generateCancellableReference(product.id, img.key, claimToken, { images: attachments, prompt, model: codexModel })
      : runCodexImage({ images: attachments, prompt, model: codexModel });
    const genSec = Math.round((Date.now() - genStart) / 1000);
    await reportCodexUsage(product.id, img.key, gen);
    if (gen.cancelled) {
      console.log(`    - ${img.label}: geração cancelada ou referência substituída pelo operador.`);
      continue;
    }
    if (!gen.ok) {
      await reportRobotError({ fase: "geracao", model: codexModel, productId: product.id, slot: img.key, error: gen.error, detail: gen.detail });
      if (!gen.blocked) await releaseSlot(product.id, img.key, claimJson.generationId);
      fail++;
      // SESSAO DO CODEX REVOGADA/EXPIRADA: nao adianta tentar mais NADA (ficaria so
      // gastando e falhando). Para o robo na hora com instrucao clara de relogin.
      if (gen.modelUnavailable) {
        console.error(gen.error, "Modelo:", codexModel, "Conta:", readCodexAccountIdentity()?.email || "indisponível", "Perfil:", codexHome, codexHomeMode());
        process.exit(3);
      }
      if (gen.authError) {
        console.error(`\n🔑 ${gen.error}`);
        console.error(`   No PC do robo:  codex logout && codex login   (depois reabra o robo com o mesmo comando --watch).`);
        console.error(`   Dica p/ nao cair tanto: conta dedicada do robo, MESMA maquina/IP residencial, e nao logar essa conta em outro lugar.`);
        process.exit(2);
      }
      // RECUSA DE POLITICA DE CONTEUDO: nao adianta tentar os outros slots nem
      // re-tentar - a OpenAI vai recusar tudo (produto licenciado). Pula o produto
      // INTEIRO na hora e avisa o app pra marcar "use suas proprias fotos".
      if (gen.blocked) {
        console.error(`    ⛔ ${img.label} bloqueado pela politica de conteudo da OpenAI (apos ${genSec}s).`);
        const retry = await reportBlocked(product.id, gen.error, img.key, claimJson.generationId);
        await releaseSlot(product.id, img.key, claimJson.generationId);
        if (retry) {
          // O app ligou o modo "sem estampa" (estampa de marca licenciada). NAO
          // marcar failCounts aqui: o produto precisa voltar no proximo poll pra
          // gerar de novo, agora com a area da estampa lisa. Marcar travaria ele
          // ate reiniciar o robo, porque failCounts vive na memoria do processo.
          console.error(`    -> O app subiu um degrau de contorno (estampa licenciada ou conteudo sensivel). O produto volta no proximo ciclo com o prompt ajustado.`);
        } else {
          console.error(`    -> Bloqueado mesmo apos os contornos. A IA nao gera. Use "Ja tenho minhas fotos" para "${product.title}".`);
          for (const i of catalogo) failCounts.set(`${product.id}:${i.key}`, MAX_SLOT_FAILS); // nao tentar mais nada deste produto
        }
        break; // proximo produto
      }
      console.error(`    ✗ geracao falhou apos ${genSec}s: ${gen.error}`);
      failCounts.set(`${product.id}:${img.key}`, (failCounts.get(`${product.id}:${img.key}`) || 0) + 1);
      continue;
    }
    if (localDir) {
      const dest = localSlotPath(product, img.key);
      mkdirSync(join(dest, ".."), { recursive: true });
      copyFileSync(gen.path, dest);
      console.log(`    ✔ salva localmente em ${genSec}s: ${dest}`);
      await releaseSlot(product.id, img.key, claimJson.generationId); // nao subiu - libera o "generating" no app
      ok++;
      continue;
    }

    const imageBase64 = readFileSync(gen.path).toString("base64");
    const sizeKb = Math.round(imageBase64.length / 1024);
    console.log(`    gerou em ${genSec}s; enviando (${sizeKb}KB base64)...`);
    const upStart = Date.now();
    try {
      const upJson = await uploadWithRetry(signal => fetch(`${baseUrl}/api/images/upload?${q}`, {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          slot: img.key,
          claimToken,
          label: img.label,
          // A foto que ESTE slot realmente usou, nao a capa: gravar sempre a foto 1
          // fazia a auditoria dizer "usei a capa" em slot que recebeu outra foto.
          refImageUrl: isFurnitureHover ? refsDoSlot.urls[0] : refsDoSlot.urls.find(url => allUrls.includes(url)) || product.refImageUrl,
          referenceUrls: refsDoSlot.urls,
          appliedCorrections: hoverCorrections?.corrections || edit?.corrections || generationContext?.corrections,
          generationId: claimJson.generationId,
          imageBase64,
          promptUsed: prompt,
          tokens: gen.usage?.tokens || null,
          rateLimits: gen.usage?.rateLimits || null,
          codexAccountEmail: readCodexAccountIdentity()?.email || null,
        }),
      }), sleep, Boolean(claimJson.generationId));
      const upSec = Math.round((Date.now() - upStart) / 1000);
      if (upJson.ok) {
        console.log(`    ✔ enviada em ${upSec}s: ${upJson.image?.publicUrl || "(ok)"}`);
        ok++;
      } else if (upJson.status === 409 && upJson.cancelled) {
        console.log(`    - geração cancelada ou substituída pelo operador: resultado ignorado.`);
      } else {
        console.error(`    ✗ upload falhou (${upJson.status}); arquivo: ${gen.path} — ${upJson.error || "resposta invalida"}`);
        await reportRobotError({ fase: "upload", model: codexModel, productId: product.id, slot: img.key, error: `upload falhou (HTTP ${upJson.status}): ${upJson.error || "resposta invalida"}` });
        failCounts.set(`${product.id}:${img.key}`, (failCounts.get(`${product.id}:${img.key}`) || 0) + 1);
        await releaseSlot(product.id, img.key, claimJson.generationId);
        fail++;
      }
    } catch (e) {
      console.error(`    ✗ upload erro: ${e.message}; arquivo: ${gen.path}`);
      await reportRobotError({ fase: "upload", model: codexModel, productId: product.id, slot: img.key, error: `upload erro: ${e.message}` });
      await releaseSlot(product.id, img.key, claimJson.generationId);
      fail++;
    }
  }
  return { ok, fail };
}

// Roda um ciclo: busca pendentes e processa. Devolve quantos havia.
async function runCycle() {
  const rolesQ = roles ? `&roles=${encodeURIComponent(roles)}` : "";
  const pendRes = await fetch(`${baseUrl}/api/images/pending?${q}${rolesQ}`);
  const pend = await pendRes.json().catch(() => ({}));
  if (!pendRes.ok || !pend.ok) {
    const msg = `ERRO ao buscar pendentes (${pendRes.status}): ${pend.error || "resposta invalida"}`;
    if (pendRes.status === 401) throw new Error(`${msg}\nToken invalido/expirado - gere outro em ${baseUrl}/api/images/robot-token`);
    throw new Error(msg);
  }

  let products = pend.products || [];
  if (limit > 0) products = products.slice(0, limit);

  if (dry) {
    console.log(`[${stamp()}] ${pend.count} pendente(s):`);
    for (const p of products) console.log(`  - ${p.id} | ${p.title} | faltam: ${(p.slots || []).join(", ")}`);
    return pend.count;
  }

  if (!products.length) return 0;
  if (pend.imageSet === "moveis" && readCodexAccountIdentity()?.email !== "contas.truthcommerce@gmail.com") {
    throw new Error("Móveis requer a conta Codex contas.truthcommerce@gmail.com. Faça login na conta autorizada e abra o robô novamente.");
  }
  console.log(`[${stamp()}] ${pend.count} produto(s) pendente(s); processando ${products.length}.`);
  let okTotal = 0;
  let failTotal = 0;
  for (const product of products) {
    const r = await processProduct(product, pend.imageSet);
    okTotal += r.ok;
    failTotal += r.fail;
  }
  console.log(`[${stamp()}] ciclo: ${okTotal} enviada(s), ${failTotal} falha(s).`);
  return pend.count;
}

if (watch) {
  console.log(`Modo vigia ligado: checando ${baseUrl} a cada ${interval}s. Ctrl+C para parar.`);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const count = await runCycle();
      if (count === 0) console.log(`[${stamp()}] nada pendente.`);
    } catch (e) {
      console.error(`[${stamp()}] ${e.message}`);
    }
    await sleep(interval * 1000);
  }
} else {
  try {
    await runCycle();
    process.exit(0);
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
}
