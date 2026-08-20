// Leitor da pagina de BUSCA do Mercado Livre para a varredura de mercado.
//
// Por que ler a pagina em vez da API: /sites/MLB/search responde 403 para esta
// aplicacao (bloqueio por aplicacao, confirmado em 2026-08-20). Do navegador do
// operador, com IP residencial, a mesma informacao esta publica na tela.
//
// Seletores VERIFICADOS contra a pagina real em 2026-08-20 (Playwright, busca
// "kit blusa termica", 60 cards). O que foi aprendido ali esta anotado em cada
// funcao - especialmente o que NAO existe na pagina.

(() => {
  "use strict";

  // Sobe junto com SCAN_PARSER_VERSION no servidor quando os seletores mudarem.
  const PARSER_VERSION = 3;

  if (!/(^|\.)mercadolivre\.com\.br$/i.test(location.hostname)) return;

  const texto = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();

  // ATENCAO: um card com desconto tem TRES precos - o riscado ("Antes: ..."), o
  // atual, e o da parcela. Pegar o primeiro `.andes-money-amount` trazia o
  // RISCADO (R$299,90 em vez de R$276,35), inflando a faixa do mercado e fazendo
  // produto caro parecer competitivo. O preco vigente e o `.poly-price__amount`.
  function lerPreco(card) {
    const bloco =
      card.querySelector(".poly-price__amount") ||
      card.querySelector(".poly-component__price .andes-money-amount:not(.andes-money-amount--previous)");
    if (!bloco) return null;
    const fracao = texto(bloco.querySelector(".andes-money-amount__fraction"));
    const centavos = texto(bloco.querySelector(".andes-money-amount__cents"));
    if (!fracao) return null;
    const numero = Number(`${fracao.replace(/\./g, "")}.${centavos || "00"}`);
    return Number.isFinite(numero) && numero > 0 ? numero : null;
  }

  // O link do titulo em anuncio PATROCINADO aponta pro redirecionador de clique
  // (click1.mercadolivre.com.br/mclics/...), nao pro anuncio. O id MLB, porem,
  // aparece na URL nos dois casos - entao a identidade vem dele, e o permalink e
  // reconstruido de forma canonica. Sem isso, todo anuncio patrocinado viraria a
  // mesma linha (o upsert e por permalink).
  function lerIdentidade(card) {
    const href = card.querySelector("a.poly-component__title, a[href*='MLB']")?.getAttribute("href") || "";
    const id = (href.match(/MLB-?(\d+)/i) || [])[1];
    if (!id) return null;
    return { mlItemId: `MLB${id}`, permalink: `https://produto.mercadolivre.com.br/MLB-${id}` };
  }

  // Badges do ML sao sprites SVG: o texto do card nao diz "FULL", quem diz e o
  // <use href="#poly_full"> e o aria-label do svg.
  function temIcone(card, spriteId, rotulo) {
    if (card.querySelector(`use[href="#${spriteId}"], use[*|href="#${spriteId}"]`)) return true;
    return Array.from(card.querySelectorAll("svg[aria-label]")).some((svg) =>
      rotulo.test(svg.getAttribute("aria-label") || "")
    );
  }

  function coletar() {
    const seletores = ["li.ui-search-layout__item", "div.ui-search-result__wrapper", "[class*='poly-card']"];
    let cards = [];
    for (const seletor of seletores) {
      cards = Array.from(document.querySelectorAll(seletor));
      if (cards.length) break;
    }

    const vistos = new Set();
    const saida = [];
    cards.forEach((card, indice) => {
      const identidade = lerIdentidade(card);
      if (!identidade || vistos.has(identidade.mlItemId)) return;
      const title = texto(card.querySelector("a.poly-component__title, h2, h3"));
      if (!title) return;
      vistos.add(identidade.mlItemId);

      const bruto = texto(card);
      saida.push({
        id: identidade.mlItemId,
        permalink: identidade.permalink,
        title,
        price: lerPreco(card),
        // Posicao ORGANICA e o unico proxy de "vende mais" que a pagina oferece
        // (ver rawText abaixo). Patrocinado nao entra na contagem: ele esta no
        // topo porque pagou, nao porque vende.
        position: indice + 1,
        sponsored: !!card.querySelector(".poly-component__ads-promotions"),
        // Selo do proprio ML; raro (2 em 60 na verificacao) mas e o sinal de
        // venda mais forte disponivel na busca.
        bestSeller: /MAIS\s+VENDIDO/i.test(bruto),
        // FULL e ICONE, nao texto. Procurar "full" no textContent achava 1 card
        // em 60; pelo svg sao 37. O identificador do sprite (#poly_full) e o
        // aria-label sao redundantes de proposito - se o ML trocar um, o outro
        // segura.
        fullShipping: temIcone(card, "poly_full", /enviado pelo full/i),
        officialStore: temIcone(card, "poly_cockade", /loja oficial/i),
        international: temIcone(card, "poly_cbt_new", /internacional/i) || /internacional/i.test(bruto),
        freeShipping: /frete\s+gr[aá]tis|chegar[aá]\s+gr[aá]tis/i.test(bruto),
        // Texto de prazo ("Chegará grátis amanhã"). A busca NAO distingue Flex de
        // Correios de Agencia - isso so existe no `shipping.logistic_type` da API,
        // que responde para item de catalogo e 403 para anuncio avulso.
        shippingText: texto(card.querySelector(".poly-component__shipping-v2")).slice(0, 120),
        sellerId: null, // a busca mostra o apelido do vendedor, nao o id numerico
        // NAO EXISTE quantidade vendida na pagina de busca: a verificacao de
        // 2026-08-20 achou ZERO ocorrencias de "N vendidos" em toda a pagina (so
        // o selo "MAIS VENDIDO", que e binario). O rawText segue sendo enviado
        // porque o layout do ML varia por experimento - se em alguma variante o
        // numero aparecer, o servidor ja sabe extrair.
        rawText: bruto.slice(0, 2000)
      });
    });
    return saida;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "truth-scan-collect") return undefined;
    // A busca renderiza no servidor mas ainda hidrata. A espera curta evita
    // capturar o esqueleto e reportar "zero cards", que o servidor trata (com
    // razao) como parser quebrado.
    const tentar = (restantes) => {
      const cards = coletar();
      if (cards.length || restantes === 0) {
        sendResponse({ ok: true, cards, parserVersion: PARSER_VERSION, sourceUrl: location.href });
        return;
      }
      setTimeout(() => tentar(restantes - 1), 700);
    };
    tentar(5);
    return true; // resposta assincrona
  });
})();
