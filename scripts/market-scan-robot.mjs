// Varredura de oportunidades no Chrome do operador, com sessao persistente.
// O mesmo comando abre o Mercado Livre, aguarda login/confirmacao humana e so
// depois reivindica o primeiro produto. Nao contorna verificacoes da plataforma.
//
// Uso:
//   npm run market-scan -- --base-url http://localhost:3000 --token <t> --batch <id>
//   Opcionais: --intervalo 30 (minimo 20 s), --perfil <pasta>.
//   --login abre apenas a etapa de login, usando o mesmo perfil da coleta.

import { chromium } from "playwright-core";
import { createInterface } from "node:readline/promises";
import { aguardarLoginDoMl, BloqueioDoMl, executarFila, resolverConfiguracao, verificarRespostaDoMl } from "./market-scan-flow.mjs";
import { extrairTelemetria, urlDeBusca, termoDeBusca, PARSER_VERSION } from "./ml-search-parse.mjs";
import { extrairCardsDoDom } from "./ml-search-dom.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).flatMap((arg, i, todos) => {
    if (!arg.startsWith("--")) return [];
    const chave = arg.slice(2);
    const proximo = todos[i + 1];
    return [[chave, !proximo || proximo.startsWith("--") ? true : proximo]];
  })
);

const baseUrl = String(args["base-url"] || process.env.ROBOT_BASE_URL || "").replace(/\/+$/, "");
const token = String(args.token || process.env.ROBOT_TOKEN || "");
const batchId = String(args.batch || "");
const soLogin = Boolean(args.login);
let configuracao;
try {
  configuracao = resolverConfiguracao(args);
} catch (erro) {
  console.error(`ERRO: ${erro.message}`);
  process.exit(1);
}
const { perfil, intervaloMs } = configuracao;

if (!soLogin && (!baseUrl || !token || !batchId)) {
  console.error("ERRO: informe --base-url, --token e --batch.");
  console.error("  Token: logado no app, abra {BASE_URL}/api/images/robot-token e copie o campo token.");
  console.error("  O login e confirmado no inicio da rodada, antes de qualquer busca.");
  process.exit(1);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const agora = () => new Date().toLocaleTimeString("pt-BR");

// Chrome que o operador JA tem (channel: "chrome"), nao um Chromium baixado -
// por isso a dependencia e playwright-core: sem download de navegador, sem inchar
// as imagens Docker do site e do worker, que rodam `npm ci` sem --omit=dev.
// A janela fica aberta para o operador fazer login e responder verificacoes.
// Headless nao serve: o ML bloqueia, e depois de ~15 buscas anonimas exige login.
// Regra do dono: nao disfarcar a automacao nem resolver verificacao sozinho.
async function abrirNavegador() {
  return chromium.launchPersistentContext(perfil, {
    channel: "chrome",
    headless: false,
    viewport: { width: 1366, height: 900 },
    locale: "pt-BR"
  });
}

async function confirmarNoTerminal(ctx, mensagem) {
  if (!process.stdin.isTTY) throw new BloqueioDoMl("Abra o comando em um terminal interativo para confirmar o login do Mercado Livre.");
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  const controller = new AbortController();
  const cancelar = () => controller.abort();
  ctx.once("close", cancelar);
  reader.once("SIGINT", cancelar);
  reader.once("close", cancelar);
  try {
    await reader.question(mensagem, { signal: controller.signal });
  } catch (erro) {
    if (controller.signal.aborted) throw new BloqueioDoMl("Confirmacao cancelada ou navegador fechado. Nenhuma nova busca foi iniciada.");
    throw erro;
  } finally {
    ctx.off("close", cancelar);
    reader.close();
  }
}

async function prepararSessao(ctx, page, opts = {}) {
  await aguardarLoginDoMl(page, {
    ...opts,
    confirmar: (mensagem) => confirmarNoTerminal(ctx, mensagem)
  });
  console.log("Login confirmado. A coleta respeitara as pausas entre buscas.");
}

async function modoLogin() {
  console.log(`Abrindo o Mercado Livre para login. Perfil: ${perfil}`);
  const ctx = await abrirNavegador();
  try {
    const page = ctx.pages()[0] || (await ctx.newPage());
    await prepararSessao(ctx, page);
    console.log("Sessao salva. O comando de coleta reutiliza este mesmo perfil.");
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function chamarApi(caminho, corpo) {
  const resposta = await fetch(`${baseUrl}${caminho}?token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo || {})
  });
  const json = await resposta.json().catch(() => ({}));
  if (!resposta.ok || json?.ok === false) throw new Error(json?.error || `HTTP ${resposta.status}`);
  return json;
}

async function capturar(page, nome) {
  const url = urlDeBusca(nome);
  const resposta = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });

  verificarRespostaDoMl(page, resposta);

  // Espera o resultado aparecer: em `domcontentloaded` a pagina tem ~10 KB e
  // nenhum anuncio.
  try {
    await page.waitForSelector("li.ui-search-layout__item, div.ui-search-result__wrapper", { timeout: 25_000 });
  } catch (erro) {
    // A pagina pode redirecionar para login depois do DOM inicial.
    verificarRespostaDoMl(page, null);
    throw erro;
  }

  // BASE: o DOM, que existe nas duas variantes da pagina.
  const cards = await page.evaluate(extrairCardsDoDom);
  if (!cards.length) {
    // O ML nao tem tela de "nenhum resultado" - busca sem sentido ainda devolve
    // dezenas de sugestoes. Lista vazia so pode ser mudanca de estrutura.
    throw new Error("nenhum anuncio reconhecido no DOM - a marcacao do card mudou");
  }

  // ENRIQUECIMENTO: quando a variante servida traz o payload de telemetria, ele
  // da venda como numero e o tipo de logistica, que o DOM nao tem.
  const html = await page.content();
  const telemetria = extrairTelemetria(html);
  if (telemetria.size) {
    for (const card of cards) {
      const t = telemetria.get(card.id);
      if (!t) continue;
      // O ML so publica a venda a partir de ~25: ausente NAO quer dizer zero.
      if (typeof t.sold_quantity === "number") card.soldQuantity = t.sold_quantity;
      if (t.first_shipping_logistic_type) card.logisticType = t.first_shipping_logistic_type;
      if (typeof t.price === "number" && t.price > 0) card.price = t.price;
      if (t.type === "PAD") card.sponsored = true;
      card.source = "dom+telemetria";
    }
  }
  return cards;
}

async function rodar() {
  const ctx = await abrirNavegador();
  const page = ctx.pages()[0] || (await ctx.newPage());
  try {
    return await executarFila({
      prepararSessao: (opts) => prepararSessao(ctx, page, opts),
      pedirItem: () => chamarApi(`/api/opportunities/scan/${batchId}/next`),
      capturar: (nome) => capturar(page, nome),
      gravar: (item, cards) => chamarApi(`/api/opportunities/scan/${batchId}/capture`, {
        itemId: item.id,
        researchLeaseGeneration: item.researchLeaseGeneration,
        sourceUrl: urlDeBusca(item.nome),
        cards
      }),
      esperar,
      intervaloMs,
      navegadorAberto: () => !page.isClosed(),
      aoResultado: ({ proximo, cards, resultado }) => {
        const comVenda = cards.filter((c) => typeof c.soldQuantity === "number").length;
        console.log(
          `[${agora()}] ${termoDeBusca(proximo.item.nome).slice(0, 42).padEnd(42)} ${resultado.gravados} anuncio(s)` +
          ` · venda em ${comVenda}/${cards.length}${comVenda === 0 ? " (SEM TELEMETRIA)" : ""}` +
          ` · faltam ${proximo.restantes - 1}`
        );
      },
      aoErro: ({ nome, erro }) => console.error(`[${agora()}] ${nome.slice(0, 45).padEnd(45)} FALHOU: ${erro.message}`)
    });
  } finally {
    await ctx.close().catch(() => {});
  }
}

try {
  if (soLogin) {
    await modoLogin();
  } else {
    console.log(`Varredura ${batchId} · parser v${PARSER_VERSION} · intervalo ${intervaloMs / 1000}s · perfil persistente ${perfil}`);
    console.log("A primeira busca so comeca depois de confirmar o login. Pausa de dois minutos a cada dez buscas.");
    const { feitos, falhas } = await rodar();
    console.log(`\nFim: ${feitos} coletado(s), ${falhas} com falha (voltam pra fila).`);
  }
} catch (erro) {
  console.error(`\nRODADA INTERROMPIDA: ${erro.message}`);
  process.exitCode = 2;
}
