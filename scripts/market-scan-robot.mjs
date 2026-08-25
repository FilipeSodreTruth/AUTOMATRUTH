// Robô da VARREDURA DE MERCADO: percorre a fila de uma rodada, abre a busca de
// cada produto no Mercado Livre e devolve os anuncios pro AutomaTruth.
//
// Roda no PC do operador, igual ao robo de imagens - e usa o MESMO token
// (/api/images/robot-token). Precisa rodar daqui porque o ML nao atende o
// servidor: /sites/MLB/search responde 403 pra esta aplicacao e a pagina publica
// responde 403 do PolicyAgent pra IP de datacenter.
//
// POR QUE NAVEGADOR DE VERDADE, E NAO fetch:
// requisicao que nao parece navegacao leva 302 pra /gz/account-verification.
// Testado em 2026-08-21 com varias combinacoes de cabecalho (User-Agent, Accept,
// Sec-Fetch-*): todas redirecionadas. Navegacao real passa.
//
// POR QUE PERFIL PERSISTENTE (e nao janela limpa a cada vez):
// o ML tolera navegacao anonima ate um limite e depois exige login - a tela de
// bloqueio vem com `loginType=negative_traffic`. Com um perfil dedicado onde o
// operador fez login UMA vez, a sessao sobrevive entre rodadas.
//
// Uso:
//   node scripts/market-scan-robot.mjs --base-url http://localhost:3001 \
//        --token <t> --batch <id> [--intervalo 4] [--perfil ~/.automatruth-chrome]
//
// Token: logado no app, abra {BASE_URL}/api/images/robot-token e copie "token".
//
// Cada rodada usa um perfil de navegador NOVO - e o que faz o ML servir a pagina
// completa (ver comentario no `perfil`). So use --login + --perfil se ele comecar
// a exigir conta.

import { chromium } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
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
const intervaloMs = Math.max(0, Number(args.intervalo || 4) * 1000);
// PERFIL LIMPO POR PADRAO. Medido em 2026-08-21, mesma URL, mesmo instante:
//   perfil reusado a exaustao -> script de 3 KB, SEM o payload de telemetria
//   perfil novo               -> script de 1,35 MB, COM o payload
// E o payload que traz venda como numero e o tipo de logistica; sem ele sobra so
// o que da pra ler do card. Um perfil limpo aguentou 8 buscas seguidas entregando
// a variante rica em todas. Entao cada rodada comeca zerada, e o perfil
// persistente (com login) fica pro caso de o ML passar a exigir conta.
const PERFIL_LOGADO = join(homedir(), ".automatruth-chrome");
const perfilDescartavel = !args.perfil && !soLoginFlag();
const perfil = args.perfil
  ? String(args.perfil)
  : (soLoginFlag() ? PERFIL_LOGADO : mkdtempSync(join(tmpdir(), "automatruth-scan-")));

function soLoginFlag() {
  return process.argv.includes("--login");
}
const soLogin = Boolean(args.login);

if (!soLogin && (!baseUrl || !token || !batchId)) {
  console.error("ERRO: informe --base-url, --token e --batch.");
  console.error("  Token: logado no app, abra {BASE_URL}/api/images/robot-token e copie o campo token.");
  console.error("  Primeira vez: node scripts/market-scan-robot.mjs --login");
  process.exit(1);
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const agora = () => new Date().toLocaleTimeString("pt-BR");

// Chrome que o operador JA tem (channel: "chrome"), nao um Chromium baixado -
// por isso a dependencia e playwright-core: sem download de navegador, sem inchar
// as imagens Docker do site e do worker, que rodam `npm ci` sem --omit=dev.
// SEMPRE com janela. Medido em 2026-08-21 na mesma busca:
//   headless                -> 403 (o proprio UA diz "HeadlessChrome")
//   headless + UA mascarado -> 200, mas 38 KB sem telemetria (pagina de desafio)
//   com janela              -> 200, 1,88 MB, telemetria completa, 50 cards
// Nao existe flag pra rodar oculto porque nao existe modo oculto que funcione -
// oferecer um seria vender uma opcao que so falha.
async function abrirNavegador({ headless = false } = {}) {
  return chromium.launchPersistentContext(perfil, {
    channel: "chrome",
    headless,
    viewport: { width: 1366, height: 900 },
    locale: "pt-BR"
  });
}

async function modoLogin() {
  console.log(`Abrindo o Mercado Livre para login. Perfil: ${perfil}`);
  console.log("Faca login e FECHE a janela quando terminar.");
  console.log(`Depois, rode a varredura acrescentando:  --perfil ${PERFIL_LOGADO}`);
  const ctx = await abrirNavegador();
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto("https://www.mercadolivre.com.br/", { waitUntil: "domcontentloaded" });
  await new Promise((resolve) => ctx.on("close", resolve));
  console.log("Sessao salva no perfil.");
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

class BloqueioDoMl extends Error {}

async function capturar(page, nome) {
  const url = urlDeBusca(nome);
  const resposta = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });

  // BLOQUEIO PARA A RODADA INTEIRA, nao so este produto. Uma vez que o ML pediu
  // login, TODA busca seguinte vai cair aqui - insistir queimaria os outros 99
  // produtos e ainda reforcaria o sinal de trafego automatizado na conta do
  // operador.
  if (page.url().includes("/gz/account-verification")) {
    throw new BloqueioDoMl(
      "o Mercado Livre pediu login (negative_traffic). Rode uma vez com --login, " +
      "entre na conta e tente de novo; se ja estava logado, espere um tempo antes de retomar."
    );
  }
  if (resposta && !resposta.ok()) {
    throw new Error(
      resposta.status() === 403
        ? "o Mercado Livre respondeu 403 (bloqueio de automacao - a janela precisa estar visivel)"
        : `o Mercado Livre respondeu ${resposta.status()}`
    );
  }

  // Espera o resultado aparecer: em `domcontentloaded` a pagina tem ~10 KB e
  // nenhum anuncio.
  await page.waitForSelector("li.ui-search-layout__item, div.ui-search-result__wrapper", { timeout: 25_000 });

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
  let feitos = 0;
  let falhas = 0;

  try {
    for (;;) {
      const proximo = await chamarApi(`/api/opportunities/scan/${batchId}/next`);
      if (proximo.done) { console.log(`[${agora()}] fila vazia.`); break; }
      if (proximo.retry) { await esperar(1_000); continue; }

      const nome = proximo.item.nome;
      try {
        const cards = await capturar(page, nome);
        const r = await chamarApi(`/api/opportunities/scan/${batchId}/capture`, {
          itemId: proximo.item.id,
          sourceUrl: urlDeBusca(nome),
          cards
        });
        feitos += 1;
        // Quantos cards vieram com venda: e o termometro do perfil. Quando o ML
        // para de servir a variante rica, a rodada NAO falha - ela segue
        // gravando anuncio sem quantidade vendida, e o ranking dos 10 mais
        // vendidos silenciosamente vira ranking de relevancia. Numa lista de 100+
        // isso passa batido se nao estiver na tela.
        const comVenda = cards.filter((c) => typeof c.soldQuantity === "number").length;
        console.log(
          `[${agora()}] ${termoDeBusca(nome).slice(0, 42).padEnd(42)} ${r.gravados} anuncio(s)` +
          ` · venda em ${comVenda}/${cards.length}${comVenda === 0 ? " (SEM TELEMETRIA - perfil cansado)" : ""}` +
          ` · faltam ${proximo.restantes - 1}`
        );
      } catch (erro) {
        if (erro instanceof BloqueioDoMl) throw erro;
        falhas += 1;
        console.error(`[${agora()}] ${nome.slice(0, 45).padEnd(45)} FALHOU: ${erro.message}`);
      }
      await esperar(intervaloMs);
    }
  } finally {
    await ctx.close().catch(() => {});
    // Perfil de uma rodada so: ~20 MB de cache cada. Sem isto, cada varredura
    // deixaria um perfil morto no /tmp ate o proximo reboot.
    if (perfilDescartavel) rmSync(perfil, { recursive: true, force: true });
  }
  return { feitos, falhas };
}

if (soLogin) {
  await modoLogin();
} else {
  console.log(`Varredura ${batchId} · parser v${PARSER_VERSION} · intervalo ${intervaloMs / 1000}s · perfil ${perfil}`);
  try {
    const { feitos, falhas } = await rodar();
    console.log(`\nFim: ${feitos} coletado(s), ${falhas} com falha (voltam pra fila).`);
  } catch (erro) {
    console.error(`\nRODADA INTERROMPIDA: ${erro.message}`);
    process.exit(2);
  }
}
