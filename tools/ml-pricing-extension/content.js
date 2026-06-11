(function () {
  const BATCH_KEY = "truthBatchState";

  init();

  async function init() {
    const params = readHashParams();

    // Modo manual: botao "Enviar resultados" para um unico produto.
    const productResultId = params.get("tmPricingResultId");
    const callbackUrl = params.get("tmPricingCallback");
    if (productResultId && callbackUrl) {
      injectManualButton(productResultId, callbackUrl);
    }

    // Modo lote: estado inicial chega no hash, o restante vive no chrome.storage
    // (sobrevive a navegacao entre lista.mercadolivre e www.mercadolivre).
    const initPayload = params.get("tmBatchInit");
    if (initPayload) {
      try {
        const state = JSON.parse(initPayload);
        if (state && Array.isArray(state.items) && state.items.length && state.callbackUrl) {
          state.index = 0;
          state.captured = Number(state.captured) || 0;
          await chrome.storage.local.set({ [BATCH_KEY]: state });
          history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      } catch {
        // hash invalido: ignora
      }
    }

    const stored = await chrome.storage.local.get(BATCH_KEY);
    const state = stored[BATCH_KEY];
    if (state && Array.isArray(state.items) && state.index < state.items.length) {
      runBatchStep(state);
    }
  }

  async function runBatchStep(state) {
    const current = state.items[state.index];
    const banner = injectBatchBanner();
    banner.update(`Buscando ${state.index + 1}/${state.items.length}: ${current.name}`);

    const cards = await waitForResultCards(12000);
    let sent = 0;
    if (cards.length) {
      const competitors = cards
        .map(cardToCompetitor)
        .filter((item) => item.title && item.price && item.permalink)
        .slice(0, 30);
      if (competitors.length) {
        try {
          const result = await chrome.runtime.sendMessage({
            type: "truth-pricing-submit",
            callbackUrl: state.callbackUrl,
            productResultId: current.id,
            competitors
          });
          if (result && result.ok) sent = result.body?.imported ?? competitors.length;
        } catch {
          // falha de envio: segue para o proximo, o produto fica pendente
        }
      }
    }

    state.captured += sent;
    state.index += 1;
    await chrome.storage.local.set({ [BATCH_KEY]: state });

    if (state.index >= state.items.length) {
      await chrome.storage.local.remove(BATCH_KEY);
      banner.update(
        `Concluido ✔ ${state.items.length} produto(s), ${state.captured} concorrente(s) capturados. Volte ao app e recarregue a pagina de precificacao.`,
        true
      );
      return;
    }

    const next = state.items[state.index];
    banner.update(`Enviado (${sent} resultados). Proximo: ${next.name}`);
    await sleep(1500 + Math.random() * 2000);
    window.location.href = searchUrlFor(next.name);
  }

  function searchUrlFor(name) {
    return `https://lista.mercadolivre.com.br/${encodeURIComponent(String(name || "")).replaceAll("%20", "-")}`;
  }

  async function waitForResultCards(timeoutMs) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const cards = collectResultCards();
      if (cards.length) {
        // resultados visiveis; pequena espera extra para precos/lazy load renderizarem
        await sleep(1200);
        return collectResultCards();
      }
      await sleep(500);
    }
    return [];
  }

  function injectBatchBanner() {
    let banner = document.getElementById("truth-pricing-batch-banner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "truth-pricing-batch-banner";
      banner.style.position = "fixed";
      banner.style.top = "0";
      banner.style.left = "0";
      banner.style.right = "0";
      banner.style.zIndex = "2147483647";
      banner.style.background = "#111827";
      banner.style.color = "#fff";
      banner.style.font = "600 13px Arial, sans-serif";
      banner.style.padding = "10px 14px";
      banner.style.display = "flex";
      banner.style.alignItems = "center";
      banner.style.gap = "12px";

      const text = document.createElement("span");
      text.id = "truth-pricing-batch-text";
      text.style.flex = "1";
      banner.appendChild(text);

      const stop = document.createElement("button");
      stop.type = "button";
      stop.textContent = "Parar busca em lote";
      stop.style.border = "0";
      stop.style.borderRadius = "6px";
      stop.style.background = "#dc2626";
      stop.style.color = "#fff";
      stop.style.font = "600 12px Arial, sans-serif";
      stop.style.padding = "8px 10px";
      stop.style.cursor = "pointer";
      stop.addEventListener("click", async () => {
        await chrome.storage.local.remove(BATCH_KEY);
        const textNode = document.getElementById("truth-pricing-batch-text");
        if (textNode) textNode.textContent = "Busca em lote interrompida. Pode fechar esta aba.";
        stop.remove();
      });
      banner.appendChild(stop);

      document.body.appendChild(banner);
    }

    return {
      update(message, done) {
        const textNode = document.getElementById("truth-pricing-batch-text");
        if (textNode) textNode.textContent = `Truth Pricing · ${message}`;
        if (done) {
          banner.style.background = "#047857";
          const stop = banner.querySelector("button");
          if (stop) stop.remove();
        }
      }
    };
  }

  function injectManualButton(productResultId, callbackUrl) {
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
        const competitors = collectResultCards()
          .map(cardToCompetitor)
          .filter((item) => item.title && item.price && item.permalink)
          .slice(0, 30);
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

  function collectResultCards() {
    const selectors = [
      "li.ui-search-layout__item",
      ".ui-search-result__wrapper",
      ".ui-search-result",
      ".poly-card"
    ];
    return uniqueElements(selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector))));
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

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function readHashParams() {
    const hash = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash;
    return new URLSearchParams(hash);
  }
})();
