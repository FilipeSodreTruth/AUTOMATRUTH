// Extrai os anuncios do HTML de uma busca do Mercado Livre.
//
// Modulo puro (string -> objetos) de proposito: e a peca que quebra quando o ML
// mexe na pagina, entao precisa ser testavel sem navegador. O robo
// (market-scan-robot.mjs) so entrega o HTML e manda o resultado pro app.
//
// FONTE PRIMARIA: o proprio ML embute na pagina o payload de telemetria que
// manda pro melidata (`printed_result`), com um registro por anuncio contendo o
// que a API de busca devolveria - e que responde 403 pra esta aplicacao:
// sold_quantity, first_shipping_logistic_type, price, price_base, discount_pct,
// type (PAD = patrocinado), has_free_shipping, position.
//
// O titulo e o link nao estao nesse payload; saem da ancora do card. ATENCAO: a
// classe fica no <h3> WRAPPER, nao na ancora - mirar a ancora devolve zero.

/** Sobe quando a extracao mudar (espelha SCAN_PARSER_VERSION no servidor). */
export const PARSER_VERSION = 5;

// Recorta SO o array `printed_result`, por balanceamento de colchetes. O HTML tem
// ~2 MB e o bloco de contexto nao e JSON puro (e uma sequencia de atribuicoes).
export function extrairTelemetria(html) {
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
      const id = String((item && item.item_id) || "").trim();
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

export function decodificarHtml(texto) {
  return String(texto)
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCharCode(Number(decimal)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, nome) => ENTIDADES[nome])
    .replace(/\s+/g, " ")
    .trim();
}

const RE_TITULO =
  /<h3[^>]*class="[^"]*poly-component__title-wrapper[^"]*"[^>]*>\s*<a\s+href="([^"]+)"[^>]*>([^<]{3,300})<\/a>/g;

export function extrairTitulos(html) {
  const porId = new Map();
  RE_TITULO.lastIndex = 0;
  let achado;
  while ((achado = RE_TITULO.exec(html))) {
    const id = (achado[1].match(/MLB-?(\d{6,})/i) || [])[1];
    if (!id) continue;
    const chave = `MLB${id}`;
    if (!porId.has(chave)) porId.set(chave, decodificarHtml(achado[2]));
  }
  return porId;
}

/**
 * Cards prontos para o app. Lanca quando nao reconhece nada: o ML NAO tem tela de
 * "nenhum resultado" - busca sem sentido ainda devolve dezenas de sugestoes
 * (verificado em 2026-08-21) -, entao lista vazia so pode ser bloqueio ou
 * mudanca de estrutura, nunca mercado vazio.
 */
export function parseBuscaMl(html) {
  if (/\/gz\/account-verification/.test(html) || html.length < 50_000) {
    throw new Error("o Mercado Livre pediu verificacao de conta (a requisicao nao passou como navegacao)");
  }

  const telemetria = extrairTelemetria(html);
  const titulos = extrairTitulos(html);
  const cards = [];

  for (const [id, item] of telemetria) {
    const title = titulos.get(id);
    // Sem titulo o anuncio nao serve pra revisao humana depois. Patrocinado
    // costuma cair aqui (o link passa pelo redirecionador de clique) e nao faz
    // falta: patrocinado nao entra na faixa de qualquer forma.
    if (!title) continue;

    cards.push({
      id,
      permalink: `https://produto.mercadolivre.com.br/MLB-${id.replace(/^MLB/, "")}`,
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

  if (!cards.length) {
    throw new Error(
      telemetria.size === 0
        ? "payload de telemetria ausente - a estrutura da pagina mudou"
        : "nenhum titulo casou com a telemetria - a marcacao do card mudou"
    );
  }
  return cards;
}

/** Nome do produto -> URL de busca do ML. */
export function urlDeBusca(nome) {
  const termo = String(nome || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase();
  return `https://lista.mercadolivre.com.br/${encodeURIComponent(termo).replace(/%2D/g, "-")}`;
}
