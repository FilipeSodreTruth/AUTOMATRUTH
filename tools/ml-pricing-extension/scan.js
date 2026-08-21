// Captura da varredura de mercado: recebe uma URL de busca do Mercado Livre,
// BAIXA o HTML e extrai os anuncios do texto. Sem abrir aba.
//
// Por que a extensao e necessaria: /sites/MLB/search responde 403 para esta
// aplicacao, e ate a pagina publica bloqueia requisicao anonima de IP de
// datacenter (403 do PolicyAgent). Do navegador do operador, com IP residencial
// e a sessao dele, a mesma pagina responde 200.
//
// POR QUE NAO USA MAIS ABA (2026-08-21): a versao anterior abria a busca em aba
// de fundo e pedia os cards a um content script. O Chrome NAO renderiza aba de
// fundo com prioridade normal - o Filipe notou que so os produtos cuja aba ele
// abriu na mao funcionavam, e os outros falhavam calados. Esperar mais nao
// resolvia: sem foco, a aba pode simplesmente nao renderizar.
//
// O fetch nao depende de renderizacao nenhuma. Tudo que a varredura precisa ja
// vem no HTML servido:
//   - `printed_result`: payload de telemetria do proprio ML, um registro por
//     anuncio, com sold_quantity, first_shipping_logistic_type, price,
//     price_base, discount_pct, type (PAD = patrocinado), has_free_shipping.
//   - o <h3 class="poly-component__title-wrapper"><a href=...>: titulo e link.
// Verificado em 2026-08-21: 60 registros, 48 organicos, 48 casados com titulo.
//
// Carregado pelo background.js via importScripts.

/* global chrome, OPPORTUNITY_TRUSTED_ORIGIN */
"use strict";

// Sobe junto com SCAN_PARSER_VERSION no servidor quando a extracao mudar.
const SCAN_PARSER_VERSION = 5;

const SCAN_TIMEOUT_FETCH_MS = 20000;

// Recorta SO o array `printed_result`, por balanceamento de colchetes. O HTML tem
// ~2 MB e o bloco de contexto nao e JSON puro (e uma sequencia de atribuicoes),
// entao parsear tudo nao e opcao.
function extrairTelemetria(html) {
  const marca = '"printed_result":[';
  const inicio = html.indexOf(marca);
  if (inicio < 0) return new Map();

  let profundidade = 0;
  let dentroDeString = false;
  let escapado = false;
  let fim = -1;
  for (let i = inicio + marca.length - 1; i < html.length; i++) {
    const c = html[i];
    if (escapado) { escapado = false; continue; }
    if (c === "\\") { escapado = true; continue; }
    if (c === '"') { dentroDeString = !dentroDeString; continue; }
    if (dentroDeString) continue;
    if (c === "[") profundidade++;
    else if (c === "]") { profundidade--; if (profundidade === 0) { fim = i; break; } }
  }
  if (fim < 0) return new Map();

  try {
    const itens = JSON.parse(html.slice(inicio + marca.length - 1, fim + 1));
    const porId = new Map();
    for (const item of itens) {
      const id = String(item && item.item_id || "").trim();
      // O mesmo anuncio aparece duas vezes quando e organico E patrocinado; a
      // primeira ocorrencia (organica) manda.
      if (id && !porId.has(id)) porId.set(id, item);
    }
    return porId;
  } catch {
    return new Map();
  }
}

const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodificar(texto) {
  return String(texto)
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCharCode(Number(decimal)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, nome) => ENTIDADES[nome])
    .trim();
}

// A classe fica no <h3> wrapper, nao na ancora - o <a> vem logo depois, com o
// href como primeiro atributo.
const RE_TITULO =
  /<h3[^>]*class="[^"]*poly-component__title-wrapper[^"]*"[^>]*>\s*<a\s+href="([^"]+)"[^>]*>([^<]{3,300})<\/a>/g;

function extrairTitulos(html) {
  const porId = new Map();
  RE_TITULO.lastIndex = 0;
  let achado;
  while ((achado = RE_TITULO.exec(html))) {
    const id = (achado[1].match(/MLB-?(\d{6,})/i) || [])[1];
    if (!id) continue;
    const chave = "MLB" + id;
    if (!porId.has(chave)) porId.set(chave, decodificar(achado[2]));
  }
  return porId;
}

function montarCards(html) {
  const telemetria = extrairTelemetria(html);
  const titulos = extrairTitulos(html);
  const cards = [];

  for (const [id, item] of telemetria) {
    const title = titulos.get(id);
    // Sem titulo o anuncio nao serve pra revisao humana depois. Patrocinado
    // costuma cair aqui (o link dele passa pelo redirecionador de clique) - e nao
    // faz falta, ja que patrocinado nao entra na faixa de qualquer forma.
    if (!title) continue;

    cards.push({
      id,
      permalink: "https://produto.mercadolivre.com.br/MLB-" + id.replace(/^MLB/, ""),
      title,
      price: typeof item.price === "number" && item.price > 0 ? item.price : null,
      priceBase: typeof item.price_base === "number" ? item.price_base : null,
      discountPct: typeof item.discount_pct === "number" ? item.discount_pct : null,
      position: typeof item.position === "number" ? item.position + 1 : null,
      sponsored: item.type === "PAD",
      soldQuantity: typeof item.sold_quantity === "number" ? item.sold_quantity : null,
      logisticType: item.first_shipping_logistic_type || null,
      fullShipping: item.first_shipping_logistic_type === "fulfillment",
      freeShipping: item.has_free_shipping === true,
      sellerId: null,
      rawText: title,
      source: "telemetry"
    });
  }
  return cards;
}

async function capturarBusca(searchUrl) {
  let url;
  try {
    url = new URL(searchUrl);
  } catch {
    throw new Error("URL invalida");
  }
  // Trava de destino: a varredura so busca no Mercado Livre. Sem isto, uma pagina
  // comprometida na origem confiavel usaria a extensao (e a sessao do operador)
  // para buscar em qualquer site.
  if (url.protocol !== "https:" || !/(^|\.)mercadolivre\.com\.br$/i.test(url.hostname)) {
    throw new Error("a varredura so busca no Mercado Livre");
  }

  const controle = new AbortController();
  const prazo = setTimeout(() => controle.abort(), SCAN_TIMEOUT_FETCH_MS);
  let html;
  try {
    const resposta = await fetch(url.toString(), { credentials: "include", signal: controle.signal });
    if (!resposta.ok) throw new Error("o Mercado Livre respondeu " + resposta.status);
    html = await resposta.text();
  } catch (erro) {
    const nome = erro && erro.name;
    throw new Error(nome === "AbortError" ? "a busca demorou demais" : ((erro && erro.message) || "falha ao buscar"));
  } finally {
    clearTimeout(prazo);
  }

  const cards = montarCards(html);
  // ZERO CARD E FALHA DE LEITURA, NUNCA MERCADO VAZIO: o ML nao tem tela de
  // "nenhum resultado" - busca sem sentido ainda devolve dezenas de sugestoes
  // (verificado em 2026-08-21). Lista vazia aqui so pode ser bloqueio ou mudanca
  // na estrutura da pagina.
  if (!cards.length) {
    throw new Error(
      html.length < 50000
        ? "o Mercado Livre devolveu uma pagina curta demais (possivel bloqueio ou pedido de login)"
        : "nenhum anuncio reconhecido no HTML - a estrutura da pagina pode ter mudado"
    );
  }
  return cards;
}

// Gatilho vindo do AutomaTruth, repassado pelo scan-bridge.js. A origem e
// validada contra a MESMA constante do fluxo de oportunidades - nenhum site
// aleatorio usa a extensao (e a sessao do operador) pra buscar.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type !== "truth-scan-capture") return undefined;

  const origemConfiavel =
    sender && sender.id === chrome.runtime.id &&
    typeof sender.origin === "string" &&
    OPPORTUNITY_TRUSTED_ORIGIN &&
    sender.origin === OPPORTUNITY_TRUSTED_ORIGIN;
  if (!origemConfiavel) {
    sendResponse({ ok: false, error: "origem nao autorizada" });
    return true;
  }

  capturarBusca(message.searchUrl)
    .then((cards) => sendResponse({ ok: true, cards, parserVersion: SCAN_PARSER_VERSION }))
    .catch((erro) => sendResponse({ ok: false, error: (erro && erro.message) || "falha na captura" }));
  return true; // resposta assincrona
});
