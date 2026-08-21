// Leitor da pagina de BUSCA do Mercado Livre para a varredura de mercado.
//
// Por que ler a pagina em vez da API: /sites/MLB/search responde 403 para esta
// aplicacao. Do navegador do operador a mesma informacao esta na pagina - e nao
// so no texto visivel.
//
// FONTE PRIMARIA: o proprio ML embute na pagina o payload de telemetria que ele
// manda pro melidata, no <script id="__NORDIC_RENDERING_CTX__">, campo
// `printed_result`. Ele traz UM registro por card com os campos que a API de
// busca devolveria: sold_quantity, first_shipping_logistic_type, price,
// price_base, type (PAD = patrocinado), has_free_shipping, discount_pct.
// Verificado em 2026-08-20: 60 registros para 60 cards, fulfillment 37 (identico
// a contagem pelo icone), PAD 12 (identico ao "Patrocinados 12" que o Avantpro
// mostra pra mesma busca).
//
// O DOM continua sendo lido porque o payload NAO tem titulo nem link - e como
// fallback, se o ML mudar a estrutura do payload.

(() => {
  "use strict";

  // Sobe junto com SCAN_PARSER_VERSION no servidor quando os seletores mudarem.
  const PARSER_VERSION = 4;

  if (!/(^|\.)mercadolivre\.com\.br$/i.test(location.hostname)) return;

  const texto = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();

  // Recorta SO o array `printed_result` do script, por balanceamento de
  // colchetes. Parsear o bloco inteiro seria 1,37 MB de JSON a cada captura, e o
  // script nao e JSON puro (e uma sequencia de atribuicoes).
  function lerPayloadDeTelemetria() {
    const raw = document.getElementById("__NORDIC_RENDERING_CTX__")?.textContent || "";
    const marca = '"printed_result":[';
    const inicio = raw.indexOf(marca);
    if (inicio < 0) return null;

    let profundidade = 0;
    let dentroDeString = false;
    let escapado = false;
    let fim = -1;
    for (let i = inicio + marca.length - 1; i < raw.length; i++) {
      const c = raw[i];
      if (escapado) { escapado = false; continue; }
      if (c === "\\") { escapado = true; continue; }
      if (c === '"') { dentroDeString = !dentroDeString; continue; }
      if (dentroDeString) continue;
      if (c === "[") profundidade++;
      else if (c === "]") { profundidade--; if (profundidade === 0) { fim = i; break; } }
    }
    if (fim < 0) return null;

    try {
      const itens = JSON.parse(raw.slice(inicio + marca.length - 1, fim + 1));
      const porId = new Map();
      for (const item of itens) {
        const id = String(item?.item_id || "").trim();
        // Item aparece duas vezes quando o mesmo anuncio e organico E patrocinado;
        // a primeira ocorrencia (organica) manda.
        if (id && !porId.has(id)) porId.set(id, item);
      }
      return porId;
    } catch {
      return null;
    }
  }

  // Fallback de preco pelo DOM. ATENCAO: um card com desconto tem TRES
  // `.andes-money-amount` - o riscado ("Antes: R$299,90"), o vigente (R$276,35) e
  // o da parcela. Pegar o primeiro trazia o RISCADO, inflando a faixa do mercado.
  function lerPrecoDoDom(card) {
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

  // O link do titulo em anuncio patrocinado aponta pro redirecionador de clique
  // (click1.mercadolivre.com.br/mclics/...), nao pro anuncio. O id MLB aparece na
  // URL nos dois casos, entao a identidade vem dele e o permalink e reconstruido.
  function lerIdentidade(card) {
    const href = card.querySelector("a.poly-component__title, a[href*='MLB']")?.getAttribute("href") || "";
    const id = (href.match(/MLB-?(\d+)/i) || [])[1];
    if (!id) return null;
    return { mlItemId: `MLB${id}`, permalink: `https://produto.mercadolivre.com.br/MLB-${id}` };
  }

  // Badges do ML sao sprites SVG: o texto do card nao diz "FULL", quem diz e o
  // <use href="#poly_full"> e o aria-label do svg. Pelo texto eram 1 em 60; pelo
  // icone, 37 - o mesmo numero que o payload de telemetria reporta.
  function temIcone(card, spriteId, rotulo) {
    if (card.querySelector(`use[href="#${spriteId}"], use[*|href="#${spriteId}"]`)) return true;
    return Array.from(card.querySelectorAll("svg[aria-label]")).some((svg) =>
      rotulo.test(svg.getAttribute("aria-label") || "")
    );
  }

  function coletar() {
    const telemetria = lerPayloadDeTelemetria();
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
      const t = telemetria?.get(identidade.mlItemId) || null;

      saida.push({
        id: identidade.mlItemId,
        permalink: identidade.permalink,
        title,
        // Preco do payload e autoritativo; o DOM e a rede de seguranca.
        price: typeof t?.price === "number" && t.price > 0 ? t.price : lerPrecoDoDom(card),
        priceBase: typeof t?.price_base === "number" ? t.price_base : null,
        discountPct: typeof t?.discount_pct === "number" ? t.discount_pct : null,
        position: typeof t?.position === "number" ? t.position + 1 : indice + 1,
        // "PAD" e o rotulo do proprio ML pra anuncio patrocinado - mais confiavel
        // que deduzir pelo bloco de promocao no DOM.
        sponsored: t ? t.type === "PAD" : !!card.querySelector(".poly-component__ads-promotions"),
        // VENDAS: numero, nao faixa de texto. O ML arredonda (100, 10000, 100000),
        // entao continua sendo piso, mas chega como inteiro e sem depender de o
        // layout imprimir "+10mil vendidos" no card - o que varia por sessao.
        soldQuantity: typeof t?.sold_quantity === "number" ? t.sold_quantity : null,
        // LOGISTICA: fulfillment | cross_docking | xd_drop_off | drop_off |
        // self_service. E o dado que a busca NAO mostra na tela e que a API nega
        // pra anuncio avulso.
        logisticType: t?.first_shipping_logistic_type || null,
        fullShipping: t ? t.first_shipping_logistic_type === "fulfillment" : temIcone(card, "poly_full", /enviado pelo full/i),
        freeShipping: t ? t.has_free_shipping === true : /frete\s+gr[aá]tis|chegar[aá]\s+gr[aá]tis/i.test(bruto),
        officialStore: temIcone(card, "poly_cockade", /loja oficial/i),
        international: temIcone(card, "poly_cbt_new", /internacional/i) || /internacional/i.test(bruto),
        bestSeller: /MAIS\s+VENDIDO/i.test(bruto),
        shippingText: texto(card.querySelector(".poly-component__shipping-v2")).slice(0, 120),
        sellerId: null, // a busca mostra o apelido do vendedor, nao o id numerico
        rawText: bruto.slice(0, 2000),
        // Diz de onde veio o dado desta linha - separa "mercado mudou" de "o ML
        // mudou o payload" quando uma analise divergir da anterior.
        source: t ? "telemetry" : "dom"
      });
    });
    return saida;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "truth-scan-collect") return undefined;

    const cards = coletar();

    // ZERO CARD NUNCA VOLTA COMO SUCESSO.
    //
    // Verificado em 2026-08-21: o Mercado Livre nao tem tela de "nenhum
    // resultado" - mesmo uma busca sem sentido ("xyzqwk-produto-inexistente")
    // devolve 53 anuncios sugeridos. Entao lista vazia so pode ser pagina ainda
    // nao renderizada ou seletor quebrado, nunca mercado vazio.
    //
    // A versao anterior tinha retry AQUI e respondia ok:true com [] ao desistir,
    // depois de ~3,5s. Em aba de fundo, que o Chrome renderiza com prioridade
    // baixa, isso estourava antes da pagina ficar pronta e o servidor recusava a
    // captura. Agora existe UMA camada de retry so - a do background, que
    // repergunta ate 25s - e aqui a resposta e apenas honesta sobre o momento.
    if (!cards.length) {
      sendResponse({ ok: false, error: "cards ainda nao renderizaram nesta aba", parserVersion: PARSER_VERSION });
      return true;
    }

    sendResponse({ ok: true, cards, parserVersion: PARSER_VERSION, sourceUrl: location.href });
    return true;
  });
})();
