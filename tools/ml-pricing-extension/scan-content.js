// Leitor da pagina de BUSCA do Mercado Livre para a varredura de mercado.
//
// Por que ler a pagina em vez da API: /sites/MLB/search responde 403 para esta
// aplicacao (bloqueio por aplicacao, confirmado em 2026-08-20 e reportado por
// varios desenvolvedores desde janeiro). Do navegador do operador, com IP
// residencial, a mesma informacao esta publica na tela.
//
// Le SO o que a API nega: preco, quantidade vendida e badge Full. Nada de dado
// privado, nada de sessao - e a mesma pagina que qualquer visitante ve.

(() => {
  "use strict";

  // Sobe junto com PARSER_VERSION no servidor quando os seletores mudarem.
  const PARSER_VERSION = 1;

  const LISTA = /(^|\.)mercadolivre\.com\.br$/i;
  if (!LISTA.test(location.hostname)) return;

  const texto = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim();

  // Preco do ML vem partido em fracao e centavos para estilizar o sobrescrito.
  function lerPreco(card) {
    const container = card.querySelector(".andes-money-amount, [class*='price']");
    if (!container) return null;
    const fracao = texto(container.querySelector(".andes-money-amount__fraction"));
    const centavos = texto(container.querySelector(".andes-money-amount__cents"));
    if (!fracao) return null;
    const numero = Number(`${fracao.replace(/\./g, "")}.${centavos || "00"}`);
    return Number.isFinite(numero) && numero > 0 ? numero : null;
  }

  function lerLink(card) {
    const anchor = card.querySelector("a[href*='/MLB-'], a[href*='mercadolivre.com.br']");
    const href = anchor?.getAttribute("href") || "";
    // Query string do ML carrega rastreamento de busca e muda a cada carregamento;
    // sem cortar, o mesmo anuncio viraria linha nova a cada captura (o upsert e
    // por permalink).
    return href ? href.split("?")[0].split("#")[0] : "";
  }

  function lerItemId(permalink) {
    const match = /MLB-?(\d+)/i.exec(permalink || "");
    return match ? `MLB${match[1]}` : "";
  }

  function coletar() {
    const seletores = [
      "li.ui-search-layout__item",
      "div.ui-search-result__wrapper",
      "[class*='poly-card']"
    ];
    let cards = [];
    for (const seletor of seletores) {
      cards = Array.from(document.querySelectorAll(seletor));
      if (cards.length) break;
    }

    const vistos = new Set();
    const saida = [];
    cards.forEach((card, indice) => {
      const permalink = lerLink(card);
      if (!permalink || vistos.has(permalink)) return;
      const title = texto(card.querySelector("h2, h3, [class*='title']"));
      if (!title) return;
      vistos.add(permalink);

      const bruto = texto(card);
      saida.push({
        id: lerItemId(permalink),
        permalink,
        title,
        price: lerPreco(card),
        position: indice + 1,
        // O badge Full aparece como texto no card ("FULL" / "Enviado pelo Full").
        fullShipping: /\bfull\b/i.test(bruto),
        freeShipping: /frete\s+gr[aá]tis/i.test(bruto),
        sellerId: null, // a pagina de busca mostra o apelido, nao o id numerico
        // Carrega o "+5mil vendidos" - o servidor extrai a faixa deste texto.
        rawText: bruto.slice(0, 2000)
      });
    });
    return saida;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "truth-scan-collect") return undefined;
    // A busca do ML renderiza no servidor, mas a pagina ainda hidrata. Uma espera
    // curta evita capturar o esqueleto e reportar "zero cards", que o servidor
    // trata (corretamente) como parser quebrado.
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
