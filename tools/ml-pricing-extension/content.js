(function () {
  const params = readHashParams();
  const productResultId = params.get("tmPricingResultId");
  const callbackUrl = params.get("tmPricingCallback");

  if (!productResultId || !callbackUrl) return;

  injectButton();

  function injectButton() {
    if (document.getElementById("truth-pricing-capture")) return;

    const button = document.createElement("button");
    button.id = "truth-pricing-capture";
    button.type = "button";
    button.textContent = "Enviar resultados para precificacao";
    button.style.position = "fixed";
    button.style.right = "18px";
    button.style.bottom = "18px";
    button.style.zIndex = "2147483647";
    button.style.border = "0";
    button.style.borderRadius = "8px";
    button.style.background = "#111827";
    button.style.color = "#fff";
    button.style.font = "600 13px Arial, sans-serif";
    button.style.padding = "12px 14px";
    button.style.boxShadow = "0 8px 24px rgba(15, 23, 42, 0.25)";
    button.style.cursor = "pointer";

    button.addEventListener("click", async () => {
      button.disabled = true;
      button.textContent = "Enviando...";
      try {
        const competitors = scrapeResults();
        if (!competitors.length) {
          throw new Error("Nenhum resultado encontrado nesta pagina.");
        }

        const result = await chrome.runtime.sendMessage({
          type: "truth-pricing-submit",
          callbackUrl,
          productResultId,
          competitors
        });

        if (!result || !result.ok) {
          throw new Error(result?.error || "Falha ao enviar resultados para o app.");
        }

        button.textContent = `Enviados: ${result.body?.imported || competitors.length}`;
      } catch (error) {
        button.disabled = false;
        button.textContent = "Tentar enviar novamente";
        alert(error instanceof Error ? error.message : "Falha ao enviar resultados.");
      }
    });

    document.body.appendChild(button);
  }

  function scrapeResults() {
    const selectors = [
      "li.ui-search-layout__item",
      ".ui-search-result__wrapper",
      ".ui-search-result",
      ".poly-card"
    ];
    const cards = uniqueElements(selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector))));

    return cards
      .map(cardToCompetitor)
      .filter((item) => item.title && item.price && item.permalink)
      .slice(0, 30);
  }

  function cardToCompetitor(card) {
    const link = card.querySelector('a[href*="MLB-"], a[href*="/p/"], a[href*="mercadolivre.com.br"]');
    const titleNode = card.querySelector(".poly-component__title, .ui-search-item__title, h2, h3") || link;
    const image = card.querySelector("img");
    const text = cleanText(card.textContent || "");
    const permalink = link ? link.href : "";
    const title = cleanText(titleNode ? titleNode.textContent || titleNode.getAttribute("title") || "" : "");
    const price = parsePriceFromCard(card);

    return {
      id: parseMlItemId(permalink),
      title,
      price,
      permalink,
      thumbnail: image ? image.currentSrc || image.src || image.getAttribute("data-src") || "" : "",
      shipping: { free_shipping: /frete\s+gratis|frete\s+grátis/i.test(text) }
    };
  }

  function parsePriceFromCard(card) {
    const amount = card.querySelector(".andes-money-amount");
    if (amount) {
      const fraction = cleanText(amount.querySelector(".andes-money-amount__fraction")?.textContent || "");
      const cents = cleanText(amount.querySelector(".andes-money-amount__cents")?.textContent || "");
      return parseBrazilianPrice(cents ? `${fraction},${cents}` : fraction);
    }

    const fraction = cleanText(card.querySelector(".price-tag-fraction")?.textContent || "");
    const cents = cleanText(card.querySelector(".price-tag-cents")?.textContent || "");
    if (fraction) return parseBrazilianPrice(cents ? `${fraction},${cents}` : fraction);

    const text = cleanText(card.textContent || "");
    const match = text.match(/R\$\s*[\d.]+(?:,\d{2})?/);
    return match ? parseBrazilianPrice(match[0]) : null;
  }

  function parseBrazilianPrice(value) {
    const normalized = String(value || "")
      .replace(/[^\d,.-]/g, "")
      .replace(/\./g, "")
      .replace(",", ".");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function parseMlItemId(value) {
    const match = String(value || "").match(/MLB-?(\d+)/i);
    return match ? `MLB${match[1]}` : "";
  }

  function cleanText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function uniqueElements(elements) {
    return Array.from(new Set(elements));
  }

  function readHashParams() {
    const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash;
    return new URLSearchParams(hash);
  }
})();
