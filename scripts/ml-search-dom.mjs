// Extracao dos anuncios pelo DOM da busca do Mercado Livre, para rodar dentro do
// navegador via page.evaluate().
//
// POR QUE EXISTEM DUAS EXTRACOES (esta e a de ml-search-parse.mjs):
// o ML serve VARIANTES diferentes da pagina de busca. Medido em 2026-08-21, na
// mesma URL e com poucos minutos de diferenca:
//   - variante A: <script __NORDIC_RENDERING_CTX__> com 1,37 MB e o payload
//     `printed_result` (vendas exatas + tipo de logistica).
//   - variante B: o mesmo script com 3 KB e NENHUM payload - mas os cards no DOM
//     trazem "+500 vendidos" como texto e o icone do Full.
// Apostar so na telemetria fazia toda captura falhar na variante B, que e
// justamente a que o navegador do operador recebe. Entao o DOM e a BASE (sempre
// existe) e a telemetria, quando vier, ENRIQUECE.

/**
 * Devolve o corpo da funcao a ser executada no navegador. String porque
 * page.evaluate serializa - nada daqui pode fechar sobre escopo do Node.
 */
export function extrairCardsDoDom() {
  const texto = (n) => (n?.textContent || "").replace(/\s+/g, " ").trim();

  const seletores = ["li.ui-search-layout__item", "div.ui-search-result__wrapper", "[class*='poly-card']"];
  let cards = [];
  for (const seletor of seletores) {
    cards = Array.from(document.querySelectorAll(seletor));
    if (cards.length) break;
  }

  // Um card com desconto tem TRES precos: o riscado ("Antes: R$299,90"), o
  // vigente e o da parcela. `.poly-price__amount` e o vigente - pegar o primeiro
  // `.andes-money-amount` trazia o riscado e inflava a faixa do mercado.
  const lerPreco = (card) => {
    const bloco =
      card.querySelector(".poly-price__amount") ||
      card.querySelector(".poly-component__price .andes-money-amount:not(.andes-money-amount--previous)");
    if (!bloco) return null;
    const fracao = texto(bloco.querySelector(".andes-money-amount__fraction"));
    const centavos = texto(bloco.querySelector(".andes-money-amount__cents"));
    if (!fracao) return null;
    const n = Number(`${fracao.replace(/\./g, "")}.${centavos || "00"}`);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  // Badges do ML sao sprites SVG: o texto do card nao diz "FULL". Pelo texto
  // eram 1 em 60; pelo icone, 37.
  const temIcone = (card, sprite, rotulo) =>
    !!card.querySelector(`use[href="#${sprite}"]`) ||
    Array.from(card.querySelectorAll("svg[aria-label]")).some((s) => rotulo.test(s.getAttribute("aria-label") || ""));

  // A foto do card e lazy: enquanto nao entra em viewport, o src pode ser um
  // placeholder e a real fica no data-src / srcset. Pegamos a maior disponivel.
  const lerFoto = (card) => {
    const img = card.querySelector("img.poly-component__picture, img[data-src], img[src]");
    if (!img) return null;
    const direto = img.getAttribute("data-src") || img.getAttribute("src") || "";
    if (direto && !direto.startsWith("data:")) return direto;
    const srcset = img.getAttribute("srcset") || "";
    const primeira = srcset.split(",")[0]?.trim().split(" ")[0];
    return primeira && !primeira.startsWith("data:") ? primeira : null;
  };

  const vistos = new Set();
  const saida = [];
  cards.forEach((card, indice) => {
    // Em anuncio patrocinado o href aponta pro redirecionador de clique, mas o id
    // MLB aparece na URL nos dois casos - a identidade vem dele e o permalink e
    // reconstruido, senao todo patrocinado viraria a mesma linha.
    // CARD DE CATALOGO: o link e /p/MLB29338349 (id do PRODUTO) e o anuncio que
    // vence a buy box vem em `wid=MLB7492066124`. A telemetria e indexada pelo
    // anuncio, entao ler o id do /p/ deixava todo card de catalogo sem venda -
    // 236 de 309 cards sem telemetria numa rodada de brinquedos (2026-09-11).
    const href = card.querySelector("a.poly-component__title, a[href*='MLB']")?.getAttribute("href") || "";
    const numero = (href.match(/[#&?]wid=MLB-?(\d{6,})/i) || href.match(/MLB-?(\d{6,})/i) || [])[1];
    if (!numero) return;
    const id = `MLB${numero}`;
    if (vistos.has(id)) return;
    const title = texto(card.querySelector("a.poly-component__title, h3, h2"));
    if (!title) return;
    vistos.add(id);

    const bruto = texto(card);
    saida.push({
      id,
      permalink: `https://produto.mercadolivre.com.br/MLB-${numero}`,
      title,
      imageUrl: lerFoto(card),
      price: lerPreco(card),
      position: indice + 1,
      sponsored: !!card.querySelector(".poly-component__ads-promotions"),
      fullShipping: temIcone(card, "poly_full", /enviado pelo full/i),
      officialStore: temIcone(card, "poly_cockade", /loja oficial/i),
      international: temIcone(card, "poly_cbt_new", /internacional/i) || /internacional/i.test(bruto),
      freeShipping: /frete\s+gr[aá]tis|chegar[aá]\s+gr[aá]tis/i.test(bruto),
      bestSeller: /MAIS\s+VENDIDO/i.test(bruto),
      // PROXY de Premium, nao o campo. `listing_type_id` NAO existe na pagina
      // (zero ocorrencias, verificado em duas buscas distintas em 2026-08-21) - so
      // vem da API, que responde 403. Parcelamento sem juros e justamente o que o
      // vendedor compra ao escolher Premium, entao correlaciona forte; mas escapa
      // em promocao do proprio ML ou loja oficial com condicao especial.
      semJuros: /sem\s+juros/i.test(bruto),
      // O texto do card carrega "+500 vendidos" nesta variante; o servidor extrai
      // a faixa dele (parseSoldBand).
      // A busca mostra o APELIDO do vendedor (nao o id numerico) e so em parte dos
      // cards - 29 de 60 na verificacao. Serve pra contar vendedores distintos.
      sellerId: texto(card.querySelector(".poly-component__seller")).slice(0, 60) || null,
      rawText: bruto.slice(0, 2000),
      soldQuantity: null,
      logisticType: null,
      source: "dom"
    });
  });
  return saida;
}
