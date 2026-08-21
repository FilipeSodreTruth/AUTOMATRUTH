// Payload de telemetria da busca do Mercado Livre - ENRIQUECIMENTO, nao base.
//
// O ML embute na pagina o registro que manda pro melidata (`printed_result`),
// com os campos que a API de busca devolveria (e que responde 403 pra esta
// aplicacao): sold_quantity, first_shipping_logistic_type, price, price_base,
// discount_pct, type (PAD = patrocinado), has_free_shipping, position.
//
// MAS ELE NEM SEMPRE VEM. Medido em 2026-08-21, na mesma URL com minutos de
// diferenca: numa sessao o script tinha 1,37 MB com o payload; noutra, 3 KB sem
// nada. Quem sempre existe e o DOM (ver ml-search-dom.mjs) - por isso o DOM e a
// base e isto aqui so enriquece quando aparece.
//
// Modulo puro (string -> Map) de proposito: e peca que quebra quando o ML mexe
// na pagina, entao precisa ser testavel sem navegador.

/** Sobe quando a extracao mudar (espelha SCAN_PARSER_VERSION no servidor). */
export const PARSER_VERSION = 6;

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

// GRADE DE FORNECEDOR NAO E TERMO DE BUSCA.
//
// Caso real: "VESTIDO ALCA VISCOLYCRA COM BABADO 10-12-14" e um vestido ADULTO
// feminino, mas o "10-12-14" (a grade da planilha) faz o Mercado Livre entender
// tamanho infantil - a busca voltava cheia de vestido de menina. A mesma frase no
// Google Imagens traz vestido adulto; quem introduz o vies e a numeracao.
//
// Removemos sequencias de tamanho antes de buscar. So sequencias: um numero
// solto continua, porque pode ser parte do nome ("Kit 3", "UV 50+", "M170").
const GRADE_NUMERICA = /\b\d{1,3}\s*[-\/]\s*\d{1,3}(?:\s*[-\/]\s*\d{1,3})*\b/g;
const GRADE_LETRA = /\b(?:pp|p|m|g|gg|xg|xgg)(?:\s*[-\/]\s*(?:pp|p|m|g|gg|xg|xgg))+\b/gi;

/** Termo de busca limpo, a partir do nome da planilha. */
export function termoDeBusca(nome) {
  return String(nome || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(GRADE_NUMERICA, " ")
    .replace(GRADE_LETRA, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Nome do produto -> URL de busca do ML. */
export function urlDeBusca(nome) {
  const termo = termoDeBusca(nome) || String(nome || "").trim().toLowerCase();
  return `https://lista.mercadolivre.com.br/${encodeURIComponent(termo.replace(/\s+/g, "-")).replace(/%2D/g, "-")}`;
}
