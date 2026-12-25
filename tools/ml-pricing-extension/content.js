(function () {
  const BATCH_KEY = "truthBatchState";
  const CAPTURE_KEY = "truthCaptureTarget";
  const COMPETITOR_ACTIVE_KEY = "truthMlCompetitorActiveFlow";

  init();

  async function init() {
    // Marcador para o app detectar que a extensao esta instalada (e a versao).
    try {
      document.documentElement.setAttribute("data-truth-capture", chrome.runtime.getManifest().version);
      document.documentElement.setAttribute("data-truth-meeting", "2");
      document.documentElement.setAttribute("data-truth-catalog", "1");
    } catch {
      // documentElement indisponivel: ignora
    }

    installMeetingBridge();
    const params = readHashParams();

    // Pesquisa publica complementar: o segredo e o plano chegam somente no
    // fragmento, que e removido antes de qualquer leitura ou renderizacao.
    const opportunityInit = params.get("tmOpportunityInit");
    if (opportunityInit) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
      try {
        const target = JSON.parse(opportunityInit);
        if (validOpportunityTarget(target) && target.expiresAt > Math.floor(Date.now() / 1000)) {
          const registration = await chrome.runtime.sendMessage({ type: "truth-opportunity-register", target });
          if (registration?.ok && Number.isInteger(registration.body?.index)) {
            runOpportunityCapture({ target, index: registration.body.index });
          }
        }
        return;
      } catch {
        // fragmento invalido: ja removido; nenhum segredo vai para a pagina
      }
    }

    // Atualizacao dos concorrentes ja escolhidos. O hash acompanha cada
    // permalink, enquanto a posicao da fila fica isolada pelo flowId.
    const competitorRefreshInit = params.get("tmMlCompetitorRefreshInit");
    if (competitorRefreshInit) {
      try {
        const target = JSON.parse(competitorRefreshInit);
        if (
          target &&
          target.flowId &&
          target.callbackUrl &&
          Array.isArray(target.selections) &&
          target.selections.length
        ) {
          const stateKey = `truthMlCompetitorRefresh:${target.flowId}`;
          const stored = await chrome.storage.local.get(stateKey);
          const state = stored[stateKey] || { target, index: 0 };
          await chrome.storage.local.set({ [stateKey]: state });
          runMlCompetitorRefresh(stateKey, state);
          return;
        }
      } catch {
        // hash invalido: ignora
      }
    }

    // Modo de selecao de concorrentes: cada fluxo fica isolado na sua propria
    // chave para nunca disputar estado com lote, descricao ou captura manual.
    const competitorInit = params.get("tmMlCompetitorInit");
    if (competitorInit) {
      try {
        const target = JSON.parse(competitorInit);
        if (target && target.flowId && target.callbackUrl) {
          const stateKey = `truthMlCompetitor:${target.flowId}`;
          const stored = await chrome.storage.local.get(stateKey);
          const state = stored[stateKey] || { target, selectedCards: [] };
          await chrome.storage.local.set({ [stateKey]: state, [COMPETITOR_ACTIVE_KEY]: target.flowId });
          runMlCompetitorSelection(target, stateKey, state);
          return;
        }
      } catch {
        // hash invalido: ignora
      }
    }

    // A busca do Mercado Livre redireciona para uma URL amigavel e remove o
    // hash. Retoma o picker salvo para que o painel sobreviva a esse redirect.
    if (onSearchPage()) {
      const active = await chrome.storage.local.get(COMPETITOR_ACTIVE_KEY);
      const flowId = active[COMPETITOR_ACTIVE_KEY];
      if (typeof flowId === "string" && flowId) {
        const stateKey = `truthMlCompetitor:${flowId}`;
        const stored = await chrome.storage.local.get(stateKey);
        const state = stored[stateKey];
        if (state?.target?.flowId === flowId && state.target.callbackUrl) {
          runMlCompetitorSelection(state.target, stateKey, state);
          return;
        }
        await chrome.storage.local.remove(COMPETITOR_ACTIVE_KEY);
      }

      const resumed = await chrome.runtime.sendMessage({ type: "truth-opportunity-resume" });
      if (
        resumed?.ok && validOpportunityTarget(resumed.body?.target) &&
        Number.isInteger(resumed.body?.index)
      ) {
        runOpportunityCapture({ target: resumed.body.target, index: resumed.body.index });
        return;
      }
    }

    // Modo manual: botao "Enviar resultados" para um unico produto.
    const productResultId = params.get("tmPricingResultId");
    const callbackUrl = params.get("tmPricingCallback");
    if (productResultId && callbackUrl) {
      injectManualButton(productResultId, callbackUrl);
    }

    // Modo captura universal: arma um alvo (produto sem anuncio no ML) para
    // selecionar a secao de QUALQUER site. O alvo chega no hash e vive no
    // chrome.storage ate o usuario enviar ou cancelar — sobrevive a navegacao.
    const captureInit = params.get("tmCaptureInit");
    if (captureInit) {
      try {
        const target = JSON.parse(captureInit);
        if (target && target.id && target.callbackUrl) {
          await chrome.storage.local.set({ [CAPTURE_KEY]: target });
          history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      } catch {
        // hash invalido: ignora
      }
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
          state.skipped = Number(state.skipped) || 0;
          state.phase = "search";
          state.attempt = 0;
          state.candidates = [];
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
      if (state.mode === "description") {
        runDescriptionStep(state);
      } else {
        runBatchStep(state);
      }
      return; // lote ativo tem prioridade sobre a captura universal
    }

    const capture = await chrome.storage.local.get(CAPTURE_KEY);
    const target = capture[CAPTURE_KEY];
    if (target && target.id && target.callbackUrl) {
      runUniversalCapture(target);
    }
  }

  // ---------------------------------------------------------------------------
  // Captura universal: seleciona a secao de QUALQUER site como fonte do produto.
  // ---------------------------------------------------------------------------

  const UI_ID = "truth-capture-ui";

  async function runOpportunityCapture(state) {
    const target = state.target;
    if (target.expiresAt <= Math.floor(Date.now() / 1000)) {
      return;
    }
    const query = target.queries[state.index];
    if (!query || query.index !== state.index || !onSearchPage()) {
      return;
    }
    try {
      const cards = await waitForVisibleOpportunityCards();
      if (cards.length === 0) {
        alert("Nenhum anuncio visivel foi encontrado. Aguarde a pagina carregar e tente novamente nesta mesma busca.");
        return;
      }
      const current = new URL(window.location.href);
      current.search = "";
      current.hash = "";
      const result = await chrome.runtime.sendMessage({
        type: "truth-opportunity-submit",
        callbackUrl: target.callbackUrl,
        token: target.token,
        flowId: target.flowId,
        itemId: target.itemId,
        batchId: target.batchId,
        projectId: target.projectId,
        userId: target.userId,
        photoEvidenceHash: target.photoEvidenceHash,
        profileConfirmationHash: target.profileConfirmationHash,
        prerequisiteHash: target.prerequisiteHash,
        queryIndex: query.index,
        queryText: query.text,
        sourceUrl: current.toString().replace(/\/$/, ""),
        capturedAt: new Date().toISOString(),
        cards
      });
      if (!result?.ok) throw new Error(result?.error || "Falha ao registrar a captura.");
      if (result.body?.completed) return;
      const nextIndex = result.body?.nextIndex;
      if (!Number.isInteger(nextIndex) || nextIndex <= state.index || !target.queries[nextIndex]) return;
      window.location.href = withOpportunityHash(searchUrlFor(target.queries[nextIndex].text), target);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Nao foi possivel registrar esta pagina de pesquisa.";
      const retry = "Tente novamente nesta mesma busca.";
      alert(message.includes(retry) ? message : `${message} ${retry}`);
    }
  }

  async function waitForVisibleOpportunityCards() {
    const attempts = 8;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const cards = collectResultCards()
        .filter(isVisibleResultCard)
        .map((card, index) => cardToOpportunity(card, index + 1))
        .filter(Boolean)
        .slice(0, 60);
      if (cards.length > 0) return cards;
      if (attempt < attempts - 1) await sleep(250);
    }
    return [];
  }

  function validOpportunityTarget(target) {
    if (!target || typeof target !== "object" || !Array.isArray(target.queries)) return false;
    if (
      !safeOpportunityId(target.flowId) || !safeOpportunityId(target.itemId) ||
      !safeOpportunityId(target.batchId) || !safeOpportunityId(target.projectId) ||
      !safeOpportunityId(target.userId) || typeof target.token !== "string" ||
      !target.token || /\s/.test(target.token) || typeof target.callbackUrl !== "string" ||
      !opportunityHash(target.photoEvidenceHash) || !opportunityHash(target.profileConfirmationHash) ||
      !opportunityHash(target.prerequisiteHash) ||
      !Number.isInteger(target.expiresAt) || target.queries.length < 3 || target.queries.length > 5
    ) return false;
    return target.queries.every((query, index) =>
      query && query.index === index && typeof query.text === "string" && query.text.length > 0 && query.text.length <= 200
    );
  }

  function safeOpportunityId(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{1,191}$/.test(value);
  }

  function opportunityHash(value) {
    return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  }

  function withOpportunityHash(baseUrl, target) {
    const url = new URL(baseUrl);
    url.hash = `tmOpportunityInit=${encodeURIComponent(JSON.stringify(target))}`;
    return url.toString();
  }

  function isVisibleResultCard(card) {
    if (
      card.hidden || card.hasAttribute?.("hidden") ||
      String(card.getAttribute("aria-hidden") || "").toLowerCase() === "true"
    ) return false;
    if (["script", "style", "noscript", "template"].includes(String(card.tagName || "").toLowerCase())) return false;
    const style = window.getComputedStyle(card);
    const opacity = String(style.opacity || "").trim();
    if (
      style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" ||
      (opacity && Number(opacity) === 0)
    ) return false;
    if (reliableOpportunityGeometry(card)) {
      const rects = Array.from(card.getClientRects());
      if (!rects.length || rects.every((rect) => rect.width <= 0 || rect.height <= 0)) return false;
    }
    return true;
  }

  function reliableOpportunityGeometry(element) {
    const view = element?.ownerDocument?.defaultView;
    return typeof element?.getClientRects === "function" && Boolean(view) &&
      typeof view.document?.elementFromPoint === "function" &&
      !/jsdom/i.test(String(view.navigator?.userAgent || ""));
  }

  function isRenderedWithin(candidate, boundary) {
    if (!candidate || !boundary) return false;
    let current = candidate;
    while (current) {
      if (!isVisibleResultCard(current)) return false;
      if (current === boundary) return true;
      current = current.parentElement;
    }
    return false;
  }

  function cardToOpportunity(card, position) {
    const link = firstRenderedDescendant(card, 'a[href*="MLB-"], a[href*="/p/"], a[href*="mercadolivre.com.br"]');
    const permalink = link?.href || "";
    const titleNode = firstRenderedDescendant(card, ".poly-component__title, .ui-search-item__title, h2, h3") || link;
    const priceNode = firstRenderedDescendant(card, ".andes-money-amount, .price-tag, [class*='price']");
    const sponsoredNode = firstRenderedDescendant(card, ".poly-component__ads-promotions, .ui-search-item__highlight-label, [class*='sponsor']");
    const shippingNode = firstRenderedDescendant(card, ".poly-component__shipping, .ui-search-item__shipping, [class*='shipping']");
    const catalogNode = firstRenderedDescendant(card, ".poly-component__catalog, .ui-search-item__catalog, [class*='catalog']");
    const title = renderedText(titleNode, card, 300);
    const priceText = renderedText(priceNode, card, 200);
    const sponsoredText = renderedText(sponsoredNode, card, 300);
    const shippingText = renderedText(shippingNode, card, 300);
    const catalogText = renderedText(catalogNode, card, 300);
    const id = parseMlItemId(permalink);
    const price = parseOpportunityPrice(priceNode, card);
    if (!id || !permalink || !title || typeof price !== "number" || price < 0 || price > 1000000) return null;
    const rawText = cleanText([title, priceText, sponsoredText, shippingText, catalogText].filter(Boolean).join(" ")).slice(0, 2000);
    return {
      id,
      permalink,
      title: title.slice(0, 300),
      price,
      position,
      sponsored: /\bpatrocinado\b/i.test(sponsoredText) ? true : null,
      catalogListing: null,
      fullShipping: null,
      freeShipping: null,
      sellerId: null,
      rawText
    };
  }

  function firstRenderedDescendant(card, selector) {
    return Array.from(card.querySelectorAll(selector)).find((candidate) => isRenderedWithin(candidate, card)) || null;
  }

  function renderedText(root, boundary, maxLength) {
    if (!isRenderedWithin(root, boundary)) return "";
    const parts = [];
    const visit = (node) => {
      if (node.nodeType === 3) {
        if (isRenderedWithin(node.parentElement, root) && typeof node.nodeValue === "string") parts.push(node.nodeValue);
        return;
      }
      if (node.nodeType !== 1 || !isRenderedWithin(node, root)) return;
      Array.from(node.childNodes || []).forEach(visit);
    };
    visit(root);
    return cleanText(parts.join("")).slice(0, maxLength);
  }

  function parseOpportunityPrice(element, boundary) {
    if (!isRenderedWithin(element, boundary)) return null;
    const fractionNode = firstRenderedDescendant(element, ".andes-money-amount__fraction, .price-tag-fraction");
    const centsNode = firstRenderedDescendant(element, ".andes-money-amount__cents, .price-tag-cents");
    const fraction = renderedText(fractionNode, element, 50);
    const cents = renderedText(centsNode, element, 2);
    if (fraction) return parseBrazilianPrice(cents ? `${fraction},${cents}` : fraction);
    const match = renderedText(element, boundary, 200).match(/R\$\s*[\d.]+(?:,\d{2})?|[\d.]+,\d{2}/);
    return match ? parseBrazilianPrice(match[0]) : null;
  }

  async function runMlCompetitorRefresh(stateKey, state) {
    if (!document.body) {
      window.addEventListener("DOMContentLoaded", () => runMlCompetitorRefresh(stateKey, state), { once: true });
      return;
    }

    const target = state.target;
    const selections = Array.isArray(target.selections) ? target.selections : [];
    const current = selections[state.index];
    if (!current || !current.mlItemId) {
      await chrome.storage.local.remove(stateKey);
      return;
    }

    const panel = createMlCompetitorRefreshPanel(target, state.index, selections.length);
    panel.update(`Lendo ${current.mlItemId}...`);
    const capture = await captureCurrentMlListing(current.mlItemId);
    panel.update(captureMessage(current.mlItemId, capture));

    try {
      const result = await chrome.runtime.sendMessage({
        type: "truth-ml-competitors-refresh",
        callbackUrl: target.callbackUrl,
        flowId: target.flowId,
        mlItemId: current.mlItemId,
        price: capture.price,
        available: capture.captureStatus === "updated",
        captureStatus: capture.captureStatus,
        rawData: JSON.stringify({
          source: onSearchPage() ? "card" : "pdp",
          url: window.location.href,
          title: cleanText(document.title || ""),
          capturedAt: new Date().toISOString(),
          actualMlItemId: capture.actualMlItemId,
          reason: capture.reason
        })
      });
      if (!result || !result.ok) {
        throw new Error(result?.error || "Falha ao atualizar concorrente.");
      }

      state.index += 1;
      if (state.index >= selections.length) {
        await chrome.storage.local.remove(stateKey);
        await chrome.storage.local.remove(COMPETITOR_ACTIVE_KEY);
        panel.done(
          capture.captureStatus === "updated"
            ? `Atualizacao concluida · ${current.mlItemId}`
            : captureMessage(current.mlItemId, capture)
        );
        return;
      }

      await chrome.storage.local.set({ [stateKey]: state });
      const next = selections[state.index];
      panel.update(`Abrindo ${next.mlItemId} (${state.index + 1}/${selections.length})`);
      window.location.href = withMlCompetitorRefreshHash(next.permalink, target);
    } catch (error) {
      panel.fail(error instanceof Error ? error.message : "Falha ao atualizar concorrente.");
    }
  }

  async function captureCurrentMlListing(expectedMlItemId) {
    const attempts = 6;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const actualMlItemId = currentMlItemId();
      if (actualMlItemId && actualMlItemId !== expectedMlItemId) {
        return {
          captureStatus: "identity_mismatch",
          price: null,
          actualMlItemId,
          reason: "loaded_item_mismatch"
        };
      }
      if (actualMlItemId === expectedMlItemId && isConfirmedUnavailable()) {
        return {
          captureStatus: "unavailable",
          price: null,
          actualMlItemId,
          reason: "listing_confirmed_unavailable"
        };
      }
      if (actualMlItemId === expectedMlItemId) {
        const price = readCurrentMlPrice(expectedMlItemId);
        if (typeof price === "number" && price > 0) {
          return { captureStatus: "updated", price, actualMlItemId, reason: "price_read" };
        }
      }
      if (attempt < attempts - 1) await sleep(500);
    }

    return {
      captureStatus: "capture_failed",
      price: null,
      actualMlItemId: currentMlItemId(),
      reason: "price_not_found_after_retries"
    };
  }

  function currentMlItemId() {
    const direct = parseMlItemId(window.location.href);
    if (direct) return direct;
    const canonical = document.querySelector("link[rel='canonical'], meta[property='og:url']");
    return parseMlItemId(canonical?.href || canonical?.getAttribute("content") || "");
  }

  function isConfirmedUnavailable() {
    const node = document.querySelector(
      ".ui-pdp-message, .ui-pdp-not-found, [data-testid='vip-state-message']"
    );
    const text = cleanText(node?.textContent || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    return /anuncio (?:esta )?(?:finalizado|pausado)|produto (?:nao )?disponivel|pagina nao encontrada/.test(text);
  }

  function captureMessage(mlItemId, capture) {
    if (capture.captureStatus === "updated") {
      return `${mlItemId} · ${formatBrazilianPrice(capture.price)}`;
    }
    if (capture.captureStatus === "unavailable") return `${mlItemId} · indisponivel`;
    if (capture.captureStatus === "identity_mismatch") return `${mlItemId} · anuncio divergente`;
    return `${mlItemId} · nao foi possivel ler o preco`;
  }

  function createMlCompetitorRefreshPanel(target, index, total) {
    const root = document.createElement("div");
    root.id = "truth-ml-competitor-refresh-panel";
    root.style.cssText =
      "position:fixed;right:18px;bottom:18px;z-index:2147483647;width:280px;background:#111827;color:#fff;" +
      "border:1px solid #334155;border-radius:8px;box-shadow:0 10px 28px rgba(15,23,42,.35);padding:12px;";

    const label = document.createElement("div");
    label.style.cssText = "font:600 11px Arial,sans-serif;color:#94a3b8;margin-bottom:3px;";
    label.textContent = `Atualizando concorrentes ${index + 1}/${total}`;
    const product = document.createElement("div");
    product.style.cssText = "font:700 13px Arial,sans-serif;line-height:1.3;margin-bottom:9px;";
    product.textContent = target.productLabel || "Produto";
    const status = document.createElement("div");
    status.style.cssText = "font:600 12px Arial,sans-serif;color:#cbd5e1;";
    root.append(label, product, status);
    document.body.appendChild(root);

    return {
      update(message) {
        status.textContent = message;
      },
      done(message) {
        root.style.background = "#047857";
        status.textContent = message;
      },
      fail(message) {
        root.style.background = "#991b1b";
        status.textContent = message;
      }
    };
  }

  function readCurrentMlPrice(mlItemId) {
    if (onSearchPage()) {
      const matchingCard = collectResultCards()
        .map((card) => ({ card, itemId: cardToCompetitor(card).id }))
        .find((entry) => entry.itemId === mlItemId)?.card;
      if (matchingCard) return parsePriceFromCard(matchingCard);
    }

    const priceNode = document.querySelector(
      ".ui-pdp-price__second-line .andes-money-amount, .ui-pdp-price__main-container .andes-money-amount, [itemprop='price']"
    );
    if (!priceNode) return null;
    const content = priceNode.getAttribute("content");
    if (content) {
      const numeric = Number(content);
      if (Number.isFinite(numeric) && numeric > 0) return numeric;
    }
    return parsePriceElement(priceNode);
  }

  function parsePriceElement(element) {
    const fraction = cleanText(element.querySelector(".andes-money-amount__fraction")?.textContent || "");
    const cents = cleanText(element.querySelector(".andes-money-amount__cents")?.textContent || "");
    if (fraction) return parseBrazilianPrice(cents ? `${fraction},${cents}` : fraction);
    const text = cleanText(element.textContent || "");
    const match = text.match(/R\$\s*[\d.]+(?:,\d{2})?|[\d.]+,\d{2}/);
    return match ? parseBrazilianPrice(match[0]) : null;
  }

  function withMlCompetitorRefreshHash(permalink, target) {
    const url = new URL(permalink);
    url.hash = `tmMlCompetitorRefreshInit=${encodeURIComponent(JSON.stringify(target))}`;
    return url.toString();
  }

  function formatBrazilianPrice(value) {
    return `R$ ${Number(value).toFixed(2).replace(".", ",")}`;
  }

  function runMlCompetitorSelection(target, stateKey, state) {
    if (!onSearchPage()) return;
    if (!document.body) {
      window.addEventListener("DOMContentLoaded", () => runMlCompetitorSelection(target, stateKey, state), { once: true });
      return;
    }

    let selectedCards = Array.isArray(state.selectedCards) ? state.selectedCards.slice() : [];
    const selectedIds = new Set(selectedCards.map((item) => item.id).filter(Boolean));
    const panel = createMlCompetitorPanel(target, selectedCards.length);
    let saving = false;

    // O Mercado Livre pode substituir o body durante a hidratacao da busca.
    // Mantemos o painel conectado e reinjetamos os controles na nova arvore.
    const keepPanelMounted = () => {
      if (!panel.root.isConnected && document.body) document.body.appendChild(panel.root);
      if (!saving) injectButtons();
    };

    const saveState = () => chrome.storage.local.set({ [stateKey]: { target, selectedCards } });
    const updatePanel = () => panel.update(selectedCards.length);
    const setPickerFrozen = (frozen) => {
      document.querySelectorAll("[data-truth-ml-competitor-pick]").forEach((button) => {
        button.disabled = frozen;
        button.style.cursor = frozen ? "wait" : "pointer";
      });
    };
    const clearButtons = () => {
      document.querySelectorAll("[data-truth-ml-competitor-pick]").forEach((button) => button.remove());
      document.querySelectorAll("[data-truth-ml-competitor-card]").forEach((card) => {
        delete card.dataset.truthMlCompetitorCard;
      });
    };

    const injectButtons = () => {
      if (saving) return;
      collectResultCards().forEach((card) => {
        if (card.dataset.truthMlCompetitorCard) return;
        const competitor = cardToCompetitor(card);
        if (!competitor.id || !competitor.permalink) return;
        card.dataset.truthMlCompetitorCard = "1";

        const button = document.createElement("button");
        button.type = "button";
        button.dataset.truthMlCompetitorPick = "1";
        button.textContent = selectedIds.has(competitor.id) ? "Selecionado" : "Selecionar";
        button.style.position = "absolute";
        button.style.top = "8px";
        button.style.left = "8px";
        button.style.zIndex = "2147483646";
        button.style.border = "0";
        button.style.borderRadius = "6px";
        button.style.background = selectedIds.has(competitor.id) ? "#047857" : "#111827";
        button.style.color = "#fff";
        button.style.font = "700 12px Arial, sans-serif";
        button.style.padding = "8px 10px";
        button.style.cursor = "pointer";
        button.style.boxShadow = "0 4px 12px rgba(15, 23, 42, 0.35)";
        button.addEventListener("click", async (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (saving) return;
          if (selectedIds.has(competitor.id)) {
            selectedIds.delete(competitor.id);
            selectedCards = selectedCards.filter((item) => item.id !== competitor.id);
            button.textContent = "Selecionar";
            button.style.background = "#111827";
          } else {
            selectedIds.add(competitor.id);
            selectedCards.push(competitor);
            button.textContent = "Selecionado";
            button.style.background = "#047857";
          }
          await saveState();
          updatePanel();
        });

        const computed = window.getComputedStyle(card).position;
        if (computed === "static") card.style.position = "relative";
        card.appendChild(button);
      });
    };

    const observer = new MutationObserver(keepPanelMounted);

    panel.save.addEventListener("click", async () => {
      if (saving) return;
      saving = true;
      observer.disconnect();
      setPickerFrozen(true);
      panel.save.disabled = true;
      panel.save.textContent = "Salvando...";
      const selections = selectedCards.filter((item) => item.id && item.permalink);
      try {
        const result = await chrome.runtime.sendMessage({
          type: "truth-ml-competitors-submit",
          callbackUrl: target.callbackUrl,
          flowId: target.flowId,
          selections
        });
        if (!result || !result.ok) {
          throw new Error(result?.error || "Falha ao salvar concorrentes.");
        }
        await chrome.storage.local.remove(stateKey);
        observer.disconnect();
        clearButtons();
        panel.done(result.body?.imported || selections.length);
      } catch (error) {
        saving = false;
        setPickerFrozen(false);
        observer.observe(document.body, { childList: true, subtree: true });
        injectButtons();
        panel.save.disabled = false;
        panel.save.textContent = `Salvar ${selectedCards.length} concorrentes`;
        alert(error instanceof Error ? error.message : "Falha ao salvar concorrentes.");
      }
    });

    panel.cancel.addEventListener("click", async () => {
      await chrome.storage.local.remove(stateKey);
      await chrome.storage.local.remove(COMPETITOR_ACTIVE_KEY);
      observer.disconnect();
      clearButtons();
      panel.root.remove();
      history.replaceState(null, "", window.location.pathname + window.location.search);
    });

    injectButtons();
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function createMlCompetitorPanel(target, count) {
    const root = document.createElement("div");
    root.id = "truth-ml-competitor-panel";
    root.style.cssText =
      "position:fixed;right:18px;bottom:18px;z-index:2147483647;width:260px;background:#111827;color:#fff;" +
      "border:1px solid #334155;border-radius:8px;box-shadow:0 10px 28px rgba(15,23,42,.35);padding:12px;";

    const label = document.createElement("div");
    label.style.cssText = "font:600 11px Arial,sans-serif;color:#94a3b8;margin-bottom:3px;";
    label.textContent = "Selecionar concorrentes para:";
    const product = document.createElement("div");
    product.style.cssText = "font:700 13px Arial,sans-serif;line-height:1.3;margin-bottom:9px;";
    product.textContent = target.productLabel || "Produto";
    const status = document.createElement("div");
    status.style.cssText = "font:600 12px Arial,sans-serif;color:#cbd5e1;margin-bottom:10px;";
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:6px;";
    const save = makeButton("", "#047857");
    save.style.flex = "1";
    const cancel = makeButton("Cancelar", "#475569");
    actions.appendChild(save);
    actions.appendChild(cancel);
    root.append(label, product, status, actions);
    document.body.appendChild(root);

    const update = (nextCount) => {
      status.textContent = `${nextCount} selecionados`;
      save.textContent = `Salvar ${nextCount} concorrentes`;
    };
    update(count);

    return {
      root,
      save,
      cancel,
      update,
      done(imported) {
        status.textContent = `${imported} concorrentes salvos`;
        root.style.background = "#047857";
        save.remove();
        cancel.remove();
      }
    };
  }

  function runUniversalCapture(target) {
    // Nao polui a propria pagina do app (origem do callback).
    try {
      if (window.location.origin === new URL(target.callbackUrl).origin) return;
    } catch {
      // callbackUrl invalido: segue mesmo assim
    }
    if (document.getElementById(UI_ID)) return;
    if (!document.body) {
      window.addEventListener("DOMContentLoaded", () => runUniversalCapture(target), { once: true });
      return;
    }
    renderCaptureLauncher(target);
  }

  function renderCaptureLauncher(target) {
    const panel = createCapturePanel();
    panel.body.innerHTML = "";

    const label = document.createElement("div");
    label.style.cssText = "font:600 12px Arial,sans-serif;color:#cbd5e1;margin-bottom:2px;";
    label.textContent = "Capturar secao para:";
    const name = document.createElement("div");
    name.style.cssText = "font:700 14px Arial,sans-serif;color:#fff;margin-bottom:10px;line-height:1.3;";
    name.textContent = target.name || "Produto";
    panel.body.appendChild(label);
    panel.body.appendChild(name);

    // Pagina de produto reconhecida (Shopee / Mercado Livre)? Oferece captura
    // AUTOMATICA (1 clique), sem precisar selecionar o bloco na mao.
    const detected = detectProductSite();
    if (detected) {
      const auto = makeButton(
        detected.kind === "shopee" ? "Capturar produto da Shopee (automatico)" : "Capturar produto automatico",
        "#2563eb"
      );
      auto.style.width = "100%";
      auto.style.marginBottom = "6px";
      auto.addEventListener("click", () => runAutoCapture(target, panel, detected));
      panel.body.appendChild(auto);
    }

    const pick = makeButton(detected ? "Selecionar secao na mao" : "Selecionar secao", detected ? "#475569" : "#047857");
    pick.style.width = "100%";
    pick.style.marginBottom = "6px";
    pick.addEventListener("click", () => startPicker(target, panel));
    panel.body.appendChild(pick);

    const hint = document.createElement("div");
    hint.style.cssText = "font:400 11px Arial,sans-serif;color:#94a3b8;margin-top:2px;";
    hint.textContent = detected
      ? "Detectei a pagina do produto. Use a captura automatica ou selecione o bloco na mao."
      : "Va ate a pagina do produto e clique no bloco com a descricao/ficha tecnica.";
    panel.body.appendChild(hint);
  }

  // Site de produto reconhecido (pra captura automatica). null = nao reconhecido.
  function detectProductSite() {
    const host = window.location.hostname;
    if (host.includes("shopee.com")) {
      const ids = shopeeIdsFromUrl(window.location.href);
      if (ids) return { kind: "shopee", shopid: ids.shopid, itemid: ids.itemid };
    }
    if (host.includes("mercadolivre.com") || host.includes("mercadolibre.com")) {
      if (!onSearchPage()) return { kind: "ml" };
    }
    return null;
  }

  function shopeeIdsFromUrl(url) {
    let match = url.match(/i\.(\d+)\.(\d+)/);
    if (match) return { shopid: match[1], itemid: match[2] };
    match = url.match(/\/product\/(\d+)\/(\d+)/);
    if (match) return { shopid: match[1], itemid: match[2] };
    return null;
  }

  async function runAutoCapture(target, panel, detected) {
    panel.body.innerHTML = "";
    const status = document.createElement("div");
    status.style.cssText = "font:600 13px Arial,sans-serif;color:#fff;";
    status.textContent = "Lendo a pagina do produto...";
    panel.body.appendChild(status);

    let source = null;
    try {
      if (detected.kind === "shopee") source = await extractShopee(detected.shopid, detected.itemid);
      else if (detected.kind === "ml") source = await collectPdpSource(8000);
    } catch {
      source = null;
    }
    if (!source) source = extractGeneric();

    if (!source || cleanMultiline(source.description || "").length < 40) {
      status.style.color = "#fca5a5";
      status.textContent = "Nao consegui ler automatico (pagina ainda carregando ou layout diferente). Selecione o bloco na mao.";
      const pick = makeButton("Selecionar secao na mao", "#047857");
      pick.style.cssText += "width:100%;margin-top:10px;";
      pick.addEventListener("click", () => startPicker(target, panel));
      panel.body.appendChild(pick);
      return;
    }
    renderPreview(target, panel, {
      via: source.via,
      title: source.title || "",
      description: source.description,
      thumbnail: source.thumbnail || "",
      images: source.images || [],
      attributes: source.attributes || []
    });
  }

  // --- Extratores automaticos ---
  // Shopee: usa a API interna v4 (same-origin no content script da shopee.com.br),
  // que devolve nome/preco/descricao/imagens/vendas em JSON.
  async function extractShopee(shopid, itemid) {
    try {
      const res = await fetch(`https://shopee.com.br/api/v4/item/get?itemid=${itemid}&shopid=${shopid}`, {
        headers: { "x-api-source": "pc", "x-shopee-language": "pt-br" },
        credentials: "include"
      });
      const json = await res.json();
      const item = json && json.data && json.data.item ? json.data.item : null;
      if (item && item.name) {
        const price = Number(item.price ?? item.price_min ?? 0) / 100000;
        const sold = Number(item.historical_sold ?? item.sold ?? 0) || 0;
        const imgs = Array.isArray(item.images) ? item.images.slice() : [];
        if (item.image && imgs.indexOf(item.image) === -1) imgs.unshift(item.image);
        const imgUrl = (hash) => `https://down-br.img.susercontent.com/file/${hash}`;
        const attributes = [];
        if (price > 0) attributes.push({ label: "Preco", value: `R$ ${price.toFixed(2)}` });
        if (sold > 0) attributes.push({ label: "Vendidos (Shopee)", value: String(sold) });
        if (item.brand) attributes.push({ label: "Marca", value: String(item.brand) });
        (Array.isArray(item.attributes) ? item.attributes : []).forEach((attr) => {
          if (attr && attr.name && attr.value) attributes.push({ label: String(attr.name), value: String(attr.value) });
        });
        // Junta as fotos da API com as do DOM (dedupe por hash) - cobre quando a
        // API devolve poucas/nenhuma imagem.
        let images = imgs.map(imgUrl).filter(Boolean);
        images = mergeByShopeeHash(images, collectShopeeImagesFromDom());
        return {
          via: "api",
          title: cleanText(item.name),
          description: cleanMultiline(item.description || ""),
          attributes: attributes.slice(0, 30),
          thumbnail: images[0] || (item.image ? imgUrl(item.image) : ""),
          images
        };
      }
    } catch {
      // cai no generico (DOM/og)
    }
    // API falhou (anti-bot/erro): usa o DOM da Shopee (galeria) + og.
    const domImages = collectShopeeImagesFromDom();
    if (domImages.length) {
      const og = (prop) => document.querySelector(`meta[property="${prop}"]`)?.getAttribute("content") || "";
      const main = document.querySelector("main, [role=main], #main, article");
      return {
        via: "pagina",
        title: cleanText(og("og:title") || document.title.replace(/\s*\|.*$/, "")),
        description: cleanMultiline(og("og:description") || (main ? main.innerText || main.textContent : "") || ""),
        attributes: [],
        thumbnail: domImages[0],
        images: domImages
      };
    }
    return extractGeneric();
  }

  // Hash da imagem Shopee a partir de uma URL/srcset: tudo depois de /file/ ate o
  // @resize/espaco/aspas; tira o sufixo _tn (miniatura/video). Formato real:
  // "br-11134207-7r98o-m8c5qyeqcrg1a2" (com hifens e letras - nao e hex puro).
  function shopeeHash(raw) {
    const match = String(raw || "").match(/\/file\/([^@\s"')]+)/i);
    if (!match) return "";
    return match[1].replace(/_tn$/i, "");
  }

  // Coleta as fotos do PRODUTO Shopee do DOM, ESCOPADO na galeria (a imagem
  // principal tem alt "Imagem do produto..."/elementtiming hero) - assim NAO pega
  // icone de pagamento (VISA/Pix), social do rodape nem produto recomendado.
  function collectShopeeImagesFromDom() {
    const hero =
      document.querySelector('img[alt^="Imagem do produto"]') ||
      document.querySelector('img[elementtiming="shopee:heroComponentPaint"]');
    const scope = (hero && hero.closest("section")) || (hero && hero.parentElement);
    if (!scope) return [];
    const out = [];
    const seen = new Set();
    const add = (raw) => {
      const hash = shopeeHash(raw);
      if (!hash || seen.has(hash)) return;
      seen.add(hash);
      out.push(`https://down-br.img.susercontent.com/file/${hash}`);
    };
    scope.querySelectorAll("img").forEach((img) => add(img.getAttribute("src") || img.currentSrc));
    scope.querySelectorAll("source[srcset]").forEach((s) => add((s.getAttribute("srcset") || "").split(" ")[0]));
    return out.slice(0, 12);
  }

  function mergeByShopeeHash(primary, extra) {
    const hashOf = (url) => shopeeHash(url) || url;
    const seen = new Set(primary.map(hashOf));
    const merged = primary.slice();
    extra.forEach((url) => {
      const h = hashOf(url);
      if (!seen.has(h)) {
        seen.add(h);
        merged.push(url);
      }
    });
    return merged.slice(0, 12);
  }

  // Fallback generico: og:tags + texto principal (qualquer site).
  function extractGeneric() {
    const og = (prop) => document.querySelector(`meta[property="${prop}"]`)?.getAttribute("content") || "";
    const main = document.querySelector("main, [role=main], #main, article");
    const description = cleanMultiline(og("og:description") || (main ? main.innerText || main.textContent : "") || "");
    const ogImage = og("og:image");
    return {
      via: "pagina",
      title: cleanText(og("og:title") || document.title.replace(/\s*\|.*$/, "")),
      description,
      attributes: [],
      thumbnail: ogImage,
      images: ogImage ? [ogImage] : []
    };
  }

  function startPicker(target, panel) {
    panel.root.style.display = "none";

    const overlay = document.createElement("div");
    overlay.id = "truth-capture-highlight";
    overlay.style.cssText =
      "position:fixed;z-index:2147483646;pointer-events:none;background:rgba(4,120,87,0.18);" +
      "border:2px solid #047857;border-radius:4px;display:none;transition:all 40ms linear;";
    document.body.appendChild(overlay);

    const tip = document.createElement("div");
    tip.id = "truth-capture-tip";
    tip.style.cssText =
      "position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#047857;color:#fff;" +
      "font:600 13px Arial,sans-serif;padding:10px 14px;text-align:center;";
    tip.textContent = "Passe o mouse sobre o bloco do produto e clique para selecionar · ESC para cancelar";
    document.body.appendChild(tip);

    let current = null;

    function isOurUi(el) {
      return Boolean(el && (el.closest("#" + UI_ID) || el.id === "truth-capture-highlight" || el.id === "truth-capture-tip"));
    }

    function onMove(event) {
      const el = document.elementFromPoint(event.clientX, event.clientY);
      if (!el || isOurUi(el)) {
        overlay.style.display = "none";
        current = null;
        return;
      }
      current = el;
      const rect = el.getBoundingClientRect();
      overlay.style.display = "block";
      overlay.style.top = rect.top + "px";
      overlay.style.left = rect.left + "px";
      overlay.style.width = rect.width + "px";
      overlay.style.height = rect.height + "px";
    }

    function cleanup() {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      tip.remove();
    }

    function onClick(event) {
      if (isOurUi(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      const el = current || event.target;
      cleanup();
      showCapturePreview(target, panel, el);
    }

    function onKey(event) {
      if (event.key === "Escape") {
        cleanup();
        panel.root.style.display = "block";
      }
    }

    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
  }

  function showCapturePreview(target, panel, element) {
    const description = cleanMultiline(element.innerText || element.textContent || "");
    const thumbnail = bestImageIn(element);
    renderPreview(target, panel, { title: "", description, thumbnail, attributes: [] });
  }

  function renderPreview(target, panel, source) {
    const description = source.description || "";
    const attributes = source.attributes || [];
    const images = source.images || [];
    panel.root.style.display = "block";
    panel.body.innerHTML = "";

    if (source.title) {
      const titleEl = document.createElement("div");
      titleEl.style.cssText = "font:700 13px Arial,sans-serif;color:#fff;margin-bottom:6px;line-height:1.3;";
      titleEl.textContent = source.title;
      panel.body.appendChild(titleEl);
    }

    // Resumo do que foi capturado (fotos/preco/vendidos/atributos).
    if (attributes.length || images.length) {
      const chips = document.createElement("div");
      chips.style.cssText = "font:600 11px Arial,sans-serif;color:#93c5fd;margin-bottom:6px;line-height:1.5;";
      const key = attributes.find((a) => /preco|preço/i.test(a.label));
      const sold = attributes.find((a) => /vendid/i.test(a.label));
      const bits = [];
      if (source.via) bits.push(source.via === "api" ? "via API Shopee" : "via pagina");
      bits.push(`${images.length} foto(s)`);
      if (key) bits.push(key.value);
      if (sold) bits.push(`${sold.value} vendidos`);
      if (attributes.length) bits.push(`${attributes.length} atributo(s)`);
      chips.textContent = bits.join(" · ");
      panel.body.appendChild(chips);
    }

    const label = document.createElement("div");
    label.style.cssText = "font:600 12px Arial,sans-serif;color:#cbd5e1;margin-bottom:6px;";
    label.textContent = `Descricao capturada (${description.length} caracteres):`;
    panel.body.appendChild(label);

    const preview = document.createElement("div");
    preview.style.cssText =
      "max-height:160px;overflow:auto;background:#0b1220;border:1px solid #334155;border-radius:6px;" +
      "padding:8px;font:400 11px/1.4 Arial,sans-serif;color:#e2e8f0;white-space:pre-wrap;margin-bottom:8px;";
    preview.textContent = description.slice(0, 1500) || "(sem texto)";
    panel.body.appendChild(preview);

    if (description.length < 40) {
      const warn = document.createElement("div");
      warn.style.cssText = "font:600 11px Arial,sans-serif;color:#fca5a5;margin-bottom:8px;";
      warn.textContent = "Texto muito curto. Escolha um bloco maior (com a descricao completa).";
      panel.body.appendChild(warn);
    }

    const send = makeButton("Enviar esta secao", "#047857");
    send.style.width = "100%";
    send.style.marginBottom = "6px";
    send.disabled = description.length < 40;
    if (send.disabled) send.style.opacity = "0.5";
    send.addEventListener("click", () => sendCapture(target, panel, source));
    panel.body.appendChild(send);

    const again = makeButton("Escolher outra secao", "#475569");
    again.style.width = "100%";
    again.addEventListener("click", () => startPicker(target, panel));
    panel.body.appendChild(again);
  }

  async function sendCapture(target, panel, source) {
    panel.body.innerHTML = "";
    const status = document.createElement("div");
    status.style.cssText = "font:600 13px Arial,sans-serif;color:#fff;";
    status.textContent = "Enviando...";
    panel.body.appendChild(status);

    try {
      const result = await chrome.runtime.sendMessage({
        type: "truth-source-submit",
        callbackUrl: target.callbackUrl,
        productReviewId: target.id,
        title: source.title ? cleanText(source.title) : cleanText(document.title),
        link: window.location.href,
        description: source.description,
        thumbnail: source.thumbnail,
        images: source.images && source.images.length ? source.images : source.thumbnail ? [source.thumbnail] : [],
        attributes: source.attributes || []
      });
      if (!result || !result.ok) {
        throw new Error(result?.error || "Falha ao enviar para o app.");
      }
      await chrome.storage.local.remove(CAPTURE_KEY);
      panel.root.style.background = "#047857";
      const chars = result.body?.chars || source.description.length;
      status.textContent = result.body?.generated
        ? `Enviado ✔ (${chars} caracteres). Descricao ja gerada — volte ao app e confira.`
        : `Enviado ✔ (${chars} caracteres). Fonte salva; gere a descricao no app.`;
      const close = makeButton("Fechar", "#0f5132");
      close.style.cssText += "width:100%;margin-top:10px;";
      close.addEventListener("click", () => panel.root.remove());
      panel.body.appendChild(close);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Falha ao enviar.";
      status.style.color = "#fca5a5";
      const retry = makeButton("Tentar de novo", "#475569");
      retry.style.cssText += "width:100%;margin-top:10px;";
      retry.addEventListener("click", () => renderPreview(target, panel, source));
      panel.body.appendChild(retry);
    }
  }

  // Maior imagem dentro do bloco selecionado (ou og:image como fallback).
  function bestImageIn(element) {
    let best = "";
    let bestArea = 0;
    element.querySelectorAll("img").forEach((img) => {
      const area = (img.naturalWidth || img.width || 0) * (img.naturalHeight || img.height || 0);
      const src = img.currentSrc || img.src || img.getAttribute("data-src") || "";
      if (src && area > bestArea) {
        bestArea = area;
        best = src;
      }
    });
    if (best) return best;
    return document.querySelector('meta[property="og:image"]')?.getAttribute("content") || "";
  }

  function createCapturePanel() {
    const root = document.createElement("div");
    root.id = UI_ID;
    root.style.cssText =
      "position:fixed;right:18px;bottom:18px;z-index:2147483647;width:320px;background:#111827;" +
      "border-radius:12px;box-shadow:0 12px 40px rgba(2,6,23,0.5);padding:14px;";

    const header = document.createElement("div");
    header.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;";
    const brand = document.createElement("span");
    brand.style.cssText = "font:800 12px Arial,sans-serif;color:#34d399;letter-spacing:0.04em;";
    brand.textContent = "TRUTH CAPTURE";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancelar";
    cancel.style.cssText =
      "border:0;background:transparent;color:#94a3b8;font:600 12px Arial,sans-serif;cursor:pointer;padding:0;";
    cancel.addEventListener("click", async () => {
      await chrome.storage.local.remove(CAPTURE_KEY);
      root.remove();
    });
    header.appendChild(brand);
    header.appendChild(cancel);

    const body = document.createElement("div");
    body.id = "truth-capture-body";

    root.appendChild(header);
    root.appendChild(body);
    document.body.appendChild(root);
    return { root, body };
  }

  function makeButton(text, background) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.style.cssText =
      `border:0;border-radius:8px;background:${background};color:#fff;font:700 13px Arial,sans-serif;` +
      "padding:10px 12px;cursor:pointer;";
    return button;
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

  // Modo descricao: busca o produto, abre o anuncio mais parecido e captura a
  // descricao + ficha tecnica da pagina do anuncio para a curadoria.
  async function runDescriptionStep(state) {
    const current = state.items[state.index];
    const banner = injectBatchBanner();
    const position = `${state.index + 1}/${state.items.length}`;

    if (state.phase === "pdp" && !onSearchPage()) {
      banner.update(`Lendo anuncio ${position}: ${current.name}`);
      const source = await collectPdpSource(12000);
      if (source) {
        try {
          const result = await chrome.runtime.sendMessage({
            type: "truth-curation-submit",
            callbackUrl: state.callbackUrl,
            productReviewId: current.id,
            title: source.title,
            link: window.location.href,
            description: source.description,
            attributes: source.attributes,
            thumbnail: source.thumbnail,
            searchCandidates: state.searchCandidates || [],
            chosenPermalink: (state.candidates || [])[state.attempt]?.permalink || ""
          });
          if (result && result.ok) {
            state.captured += 1;
            await advanceDescriptionQueue(state, banner, "Descricao enviada");
            return;
          }
        } catch {
          // falha de envio: tenta o proximo candidato abaixo
        }
      }

      state.attempt = (state.attempt || 0) + 1;
      const fallback = (state.candidates || [])[state.attempt];
      if (fallback) {
        await chrome.storage.local.set({ [BATCH_KEY]: state });
        banner.update(`Sem descricao utilizavel; tentando outro anuncio para ${current.name}`);
        await sleep(1200 + Math.random() * 1500);
        window.location.href = fallback.permalink;
        return;
      }
      if (state.pick === "manual") {
        // anuncio escolhido sem descricao: devolve a escolha ao usuario
        state.phase = "search";
        state.candidates = [];
        await chrome.storage.local.set({ [BATCH_KEY]: state });
        banner.update(`Este anuncio nao tem descricao utilizavel. Escolha outro para ${current.name}.`);
        await sleep(1800);
        window.location.href = searchUrlFor(current.name);
        return;
      }
      state.skipped = (state.skipped || 0) + 1;
      await advanceDescriptionQueue(state, banner, "Produto sem descricao utilizavel");
      return;
    }

    const manual = state.pick === "manual";

    // Modo manual fora da busca: usuario navegou ate um anuncio por conta
    // propria; oferece capturar esta pagina para o produto atual.
    if (manual && !onSearchPage()) {
      banner.update(`${position} · ${current.name} — capture este anuncio ou volte para a busca`);
      injectSkipButton(state, banner);
      injectManualCaptureButton(state, banner);
      return;
    }

    banner.update(manual ? `Escolha o anuncio ${position}: ${current.name}` : `Buscando ${position}: ${current.name}`);
    if (!onSearchPage()) {
      // navegacao inesperada: volta para a busca do produto atual
      await sleep(1000);
      window.location.href = searchUrlFor(current.name);
      return;
    }

    const cards = await waitForResultCards(12000);

    // Modo manual: injeta botao "Usar este anuncio" em cada resultado e espera o clique.
    if (manual) {
      injectSkipButton(state, banner);
      if (!cards.length) {
        banner.update(`Nenhum resultado para ${current.name}. Refine a busca nesta aba ou pule o produto.`);
        return;
      }
      banner.update(`Escolha o anuncio ${position}: ${current.name} — clique em "Usar este anuncio" no resultado certo`);
      injectPickButtons(state, cards, current);
      return;
    }

    const candidates = rankDescriptionCandidates(cards, current);
    if (!candidates.length) {
      state.skipped = (state.skipped || 0) + 1;
      await advanceDescriptionQueue(state, banner, "Nenhum anuncio parecido encontrado");
      return;
    }

    state.phase = "pdp";
    state.attempt = 0;
    state.candidates = candidates.slice(0, 3).map((item) => ({ title: item.title, permalink: item.permalink }));
    // top 10 da busca vira candidatos no app, para a revisao manual ter anuncios reais
    state.searchCandidates = candidates.slice(0, 10).map((item) => ({
      id: item.id,
      title: item.title,
      price: item.price,
      permalink: item.permalink,
      thumbnail: item.thumbnail,
      score: item.score,
      rating: item.rating,
      reviewsCount: item.reviewsCount,
      bestSeller: item.bestSeller
    }));
    await chrome.storage.local.set({ [BATCH_KEY]: state });
    banner.update(`Abrindo melhor anuncio para ${current.name}`);
    await sleep(1200 + Math.random() * 1500);
    window.location.href = state.candidates[0].permalink;
  }

  // Botoes "Usar este anuncio" sobre cada card de resultado (modo manual).
  function injectPickButtons(state, cards, current) {
    cards.forEach((card) => {
      if (card.dataset.truthPick) return;
      card.dataset.truthPick = "1";
      const competitor = cardToCompetitor(card);
      if (!competitor.permalink) return;

      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "✓ Usar este anuncio";
      button.style.position = "absolute";
      button.style.top = "8px";
      button.style.left = "8px";
      button.style.zIndex = "2147483646";
      button.style.border = "0";
      button.style.borderRadius = "6px";
      button.style.background = "#047857";
      button.style.color = "#fff";
      button.style.font = "700 12px Arial, sans-serif";
      button.style.padding = "8px 10px";
      button.style.cursor = "pointer";
      button.style.boxShadow = "0 4px 12px rgba(15, 23, 42, 0.35)";
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        button.textContent = "Abrindo...";
        state.phase = "pdp";
        state.attempt = 0;
        state.candidates = [{ title: competitor.title, permalink: competitor.permalink }];
        state.searchCandidates = rankDescriptionCandidates(cards, current).slice(0, 10).map((item) => ({
          id: item.id,
          title: item.title,
          price: item.price,
          permalink: item.permalink,
          thumbnail: item.thumbnail,
          score: item.score,
          rating: item.rating,
          reviewsCount: item.reviewsCount,
          bestSeller: item.bestSeller
        }));
        await chrome.storage.local.set({ [BATCH_KEY]: state });
        window.location.href = competitor.permalink;
      });

      const computed = window.getComputedStyle(card).position;
      if (computed === "static") card.style.position = "relative";
      card.appendChild(button);
    });
  }

  // Botao "Pular produto" no banner (modo manual).
  function injectSkipButton(state, banner) {
    if (document.getElementById("truth-skip-product")) return;
    const container = document.getElementById("truth-pricing-batch-banner");
    if (!container) return;
    const skip = document.createElement("button");
    skip.id = "truth-skip-product";
    skip.type = "button";
    skip.textContent = "Pular produto";
    skip.style.border = "0";
    skip.style.borderRadius = "6px";
    skip.style.background = "#475569";
    skip.style.color = "#fff";
    skip.style.font = "600 12px Arial, sans-serif";
    skip.style.padding = "8px 10px";
    skip.style.cursor = "pointer";
    skip.addEventListener("click", async () => {
      skip.remove();
      state.skipped = (state.skipped || 0) + 1;
      await advanceDescriptionQueue(state, banner, "Produto pulado");
    });
    const stop = container.querySelector("button");
    container.insertBefore(skip, stop);
  }

  // Botao "Capturar este anuncio" no banner quando o usuario navegou ate uma
  // pagina de anuncio por conta propria (modo manual).
  function injectManualCaptureButton(state, banner) {
    if (document.getElementById("truth-capture-pdp")) return;
    const container = document.getElementById("truth-pricing-batch-banner");
    if (!container) return;
    const capture = document.createElement("button");
    capture.id = "truth-capture-pdp";
    capture.type = "button";
    capture.textContent = "Capturar este anuncio";
    capture.style.border = "0";
    capture.style.borderRadius = "6px";
    capture.style.background = "#047857";
    capture.style.color = "#fff";
    capture.style.font = "700 12px Arial, sans-serif";
    capture.style.padding = "8px 10px";
    capture.style.cursor = "pointer";
    capture.addEventListener("click", async () => {
      capture.remove();
      state.phase = "pdp";
      state.attempt = 0;
      state.candidates = [{ title: cleanText(document.title), permalink: window.location.href }];
      await chrome.storage.local.set({ [BATCH_KEY]: state });
      runDescriptionStep(state);
    });
    const stop = container.querySelector("button");
    container.insertBefore(capture, stop);
  }

  async function advanceDescriptionQueue(state, banner, note) {
    document.getElementById("truth-skip-product")?.remove();
    document.getElementById("truth-capture-pdp")?.remove();
    state.index += 1;
    state.phase = "search";
    state.attempt = 0;
    state.candidates = [];
    state.searchCandidates = [];
    await chrome.storage.local.set({ [BATCH_KEY]: state });

    if (state.index >= state.items.length) {
      await chrome.storage.local.remove(BATCH_KEY);
      const skipped = state.skipped ? `, ${state.skipped} sem fonte` : "";
      banner.update(
        `Concluido ✔ ${state.items.length} produto(s), ${state.captured} descricao(oes) capturadas${skipped}. Volte ao app e recarregue o dashboard.`,
        true
      );
      return;
    }

    const next = state.items[state.index];
    banner.update(`${note}. Proximo: ${next.name}`);
    await sleep(1500 + Math.random() * 2000);
    window.location.href = searchUrlFor(next.name);
  }

  // Considera apenas os 10 primeiros resultados e rankeia por similaridade de
  // titulo com o nome do produto (bonus quando a marca aparece no titulo).
  // O corte de relevancia usa so a similaridade; popularidade (avaliacoes e
  // selo "mais vendido") apenas desempata entre anuncios igualmente parecidos.
  function rankDescriptionCandidates(cards, item) {
    const brand = String(item.brand || "").toLowerCase().trim();
    return cards
      .map(cardToCompetitor)
      .filter((candidate) => candidate.title && candidate.permalink)
      .slice(0, 10)
      .map((candidate) => {
        let score = titleSimilarity(item.name, candidate.title);
        if (brand && candidate.title.toLowerCase().includes(brand)) score += 0.3;
        const popularity =
          Math.min(0.2, Math.log10(1 + (candidate.reviewsCount || 0)) * 0.06) + (candidate.bestSeller ? 0.1 : 0);
        return { ...candidate, score, finalScore: score + popularity };
      })
      .filter((candidate) => candidate.score >= 0.35)
      .sort((a, b) => b.finalScore - a.finalScore);
  }

  function titleSimilarity(a, b) {
    const left = uniqueTokens(a);
    const right = new Set(uniqueTokens(b));
    if (!left.length || !right.size) return 0;
    return left.filter((token) => right.has(token)).length / left.length;
  }

  function uniqueTokens(value) {
    const stop = new Set(["de", "da", "do", "das", "dos", "com", "para", "produto", "novo", "original"]);
    const tokens = String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s.-]/g, " ")
      .split(/\s+/)
      .filter((token) => token.length >= 3 && !stop.has(token));
    return [...new Set(tokens)];
  }

  function onSearchPage() {
    if (window.location.hostname === "lista.mercadolivre.com.br") return true;
    return Boolean(document.querySelector(".ui-search-results, .ui-search-layout"));
  }

  async function collectPdpSource(timeoutMs) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const node = document.querySelector(".ui-pdp-description__content, .item-description, [data-testid='content']");
      const description = cleanMultiline(node ? node.innerText || node.textContent : "");
      if (description.length >= 40) {
        const title = cleanText(
          document.querySelector("h1.ui-pdp-title")?.textContent || document.title.replace(/\s*\|.*$/, "")
        );
        const galleryImgs = Array.from(document.querySelectorAll(".ui-pdp-gallery__figure img, figure.ui-pdp-gallery__figure img"))
          .map((img) => img.getAttribute("data-zoom") || img.currentSrc || img.src || "")
          .filter(Boolean);
        const ogImage = document.querySelector('meta[property="og:image"]')?.getAttribute("content") || "";
        const images = [...new Set([...galleryImgs, ogImage].filter(Boolean))];
        return { title, description, attributes: collectPdpAttributes(), thumbnail: images[0] || ogImage, images };
      }
      await sleep(600);
    }
    return null;
  }

  function collectPdpAttributes() {
    const fromTables = Array.from(document.querySelectorAll(".ui-vpp-striped-specs__table tr, .andes-table tr"))
      .map((row) => ({
        label: cleanText(row.querySelector("th")?.textContent || ""),
        value: cleanText(row.querySelector("td")?.textContent || "")
      }))
      .filter((attr) => attr.label && attr.value);
    const fromHighlights = Array.from(document.querySelectorAll(".ui-vpp-highlighted-specs__key-value"))
      .map((node) => {
        const text = cleanText(node.textContent || "");
        const separator = text.indexOf(":");
        if (separator <= 0) return null;
        return { label: text.slice(0, separator).trim(), value: text.slice(separator + 1).trim() };
      })
      .filter((attr) => attr && attr.label && attr.value);

    const seen = new Set();
    return [...fromTables, ...fromHighlights]
      .filter((attr) => {
        const key = attr.label.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 30);
  }

  function cleanMultiline(value) {
    return String(value || "")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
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

  function installMeetingBridge() {
    if (window.location.hostname === "lista.mercadolivre.com.br") {
      chrome.runtime.onMessage?.addListener((message, _sender, respond) => {
        if (message?.type !== "truth-meeting-read") return false;
        const term = path => decodeURIComponent(path).normalize("NFC").toLowerCase().replace(/\/+$/, "");
        const status = window.performance?.getEntriesByType?.("navigation")?.[0]?.responseStatus;
        if ([401, 403, 429].includes(status)) {
          respond({ blocked: true });
        } else if (term(window.location.pathname) !== term(new URL(message.searchUrl).pathname)) {
          respond({ differentSearch: true });
        } else {
          respond({ cards: meetingCards() });
        }
        return false;
      });
      return;
    }
    // Um clique autoriza a lista fechada de buscas. O app recebe cada resultado separadamente.
    let batchId = null;
    window.addEventListener?.("message", async event => {
      if (event.source !== window || event.origin !== window.location.origin ||
          !/^\/pre-venda\/?$/.test(window.location.pathname)) return;
      const { type, requestId, urls } = event.data || {};
      if (!requestId || typeof requestId !== "string") return;
      if (type === "truth-catalog-stop" && requestId === batchId) {
        batchId = null;
        chrome.runtime.sendMessage({ type, requestId }).catch(() => {});
        return;
      }
      if (type !== "truth-catalog-search" || batchId || !navigator.userActivation.isActive ||
          !Array.isArray(urls) || !urls.length || urls.length > 100) return;
      batchId = requestId;
      let failures = 0;
      let blocked = false;
      try {
        for (const [index, searchUrl] of urls.entries()) {
          if (batchId !== requestId || !/^\/pre-venda\/?$/.test(window.location.pathname)) break;
          const result = await chrome.runtime.sendMessage({type, requestId, searchUrl});
          if (batchId !== requestId) break;
          window.postMessage({type:"truth-catalog-result", requestId, index, ok:!!result?.ok, cards:result?.cards},event.origin);
          if (result?.blocked) {
            blocked = true;
            break;
          }
          failures = result?.ok ? 0 : failures + 1;
          if (failures >= 2) break;
        }
      } catch {
        // A página preserva os resultados recebidos até uma desconexão.
      } finally {
        if (batchId === requestId) {
          batchId = null;
          window.postMessage({type:"truth-catalog-end", requestId, blocked},event.origin);
        }
      }
    });
    // O app pode chegar à pré-venda por navegação interna. A origem é conferida no serviço.
    window.addEventListener?.("message", async event => {
      if (event.source !== window || event.origin !== window.location.origin ||
          !/^\/pre-venda\/?$/.test(window.location.pathname) || event.data?.type !== "truth-meeting-search" ||
          typeof event.data.requestId !== "string" || !navigator.userActivation.isActive) return;
      const {requestId, searchUrl} = event.data;
      let result;
      try {
        result = await chrome.runtime.sendMessage({ type: "truth-meeting-search", searchUrl });
      } catch {
        // A extensão pode ter sido recarregada com a reunião aberta.
      }
      window.postMessage({
        type: "truth-meeting-result", requestId, ok: !!result?.ok, cards: result?.cards,
        error: result?.error || "Confira a extensão e recarregue a pré-venda."
      }, event.origin);
    });
  }

  function meetingThumbnail(card) {
    // Fora da primeira dobra, o ML costuma usar um GIF provisório no src.
    const img = card.querySelector("img.poly-component__picture, .poly-card__portada img, img.ui-search-result-image__element") ||
      card.querySelector("img");
    if (!img) return;
    const sources = [img.getAttribute("data-src"), img.getAttribute("data-lazy-src"), img.currentSrc, img.src,
      img.getAttribute("data-srcset"), img.getAttribute("srcset")];
    for (const source of sources) {
      for (const candidate of (source || "").split(/,\s+/)) {
        const value = candidate.trim().split(/\s/)[0];
        if (!value || value.startsWith("data:")) continue;
        try {
          const url = new URL(value, window.location.href);
          if (url.protocol === "https:" && /(^|\.)mlstatic\.com$/.test(url.hostname) &&
              !url.username && !url.password && !url.port && !/placeholder|transparent|blank\./i.test(url.pathname)) return url.href;
        } catch { /* Próxima fonte da mesma foto. */ }
      }
    }
  }

  function meetingCards() {
    const offers = new Map();
    for (const card of collectResultCards()) {
      if (!isVisibleResultCard(card)) continue;
      const titleNode = card.querySelector("a.poly-component__title, .poly-component__title-wrapper a, .ui-search-item__title") ||
        card.querySelector("a[href*='mercadolivre.com.br']");
      const link = titleNode?.closest("a") || card.querySelector("a[href*='mercadolivre.com.br']");
      const title = cleanText(titleNode?.textContent);
      const price = parsePriceFromCard(card);
      if (!link?.href || !title || !(price > 0)) continue;
      const url = new URL(link.href);
      if (url.protocol !== "https:" || !/(^|\.)mercadolivre\.com\.br$/.test(url.hostname) ||
          url.username || url.password || url.hostname === "click.mercadolivre.com.br") continue;
      url.hash = "";
      const thumbnail = meetingThumbnail(card) || offers.get(url.href)?.thumbnail;
      offers.set(url.href, {title: title.slice(0, 500), price, permalink: url.href, ...(thumbnail ? {thumbnail} : {})});
      if (offers.size >= 30) break;
    }
    return [...offers.values()];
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
    const reviews = parseReviewsFromCard(card);
    const highlight = cleanText(card.querySelector(".poly-component__highlight, .ui-search-item__highlight-label")?.textContent || "");
    const sellerId = cleanText(card.getAttribute("data-seller-id") || link?.getAttribute("data-seller-id") || "");
    const catalogProductId = cleanText(
      card.getAttribute("data-catalog-product-id") || link?.getAttribute("data-catalog-product-id") || ""
    );
    const attributes = parseCardJsonData(card.getAttribute("data-attributes"));
    const rawData = parseCardJsonData(card.getAttribute("data-raw-data") || card.getAttribute("data-item"));
    const metadataMlItemId = metadataItemId(card, link, rawData);
    const permalinkMlItemId = parseMlItemId(permalink);

    return {
      id: permalinkMlItemId || metadataMlItemId,
      ...(metadataMlItemId ? { item_id: metadataMlItemId } : {}),
      title,
      price,
      permalink,
      thumbnail: image ? image.currentSrc || image.src || image.getAttribute("data-src") || "" : "",
      shipping: { free_shipping: /frete\s+gratis|frete\s+grátis/i.test(text) },
      rating: reviews.rating,
      reviewsCount: reviews.count,
      bestSeller: /mais\s+vendido/i.test(highlight),
      ...(sellerId ? { sellerId } : {}),
      ...(catalogProductId ? { catalogProductId } : {}),
      ...(attributes ? { attributes } : {}),
      ...(rawData ? { rawData } : {})
    };
  }

  function parseCardJsonData(value) {
    if (!value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  function parseReviewsFromCard(card) {
    const totalText = cleanText(card.querySelector(".poly-reviews__total, .ui-search-reviews__amount")?.textContent || "");
    const count = Number(totalText.replace(/\D/g, "")) || 0;
    const ratingText = cleanText(card.querySelector(".poly-reviews__rating, .ui-search-reviews__rating-number")?.textContent || "");
    const rating = Number(ratingText.replace(",", ".")) || null;
    return { count, rating };
  }

  function parsePriceFromCard(card) {
    // O primeiro valor no DOM pode ser o preço original ou uma parcela.
    const current = card.querySelector(".poly-price__current, .ui-search-price__second-line");
    const amounts = Array.from((current || card).querySelectorAll(".andes-money-amount"));
    const amount = amounts.find(node => !node.closest(
      "s, del, .andes-money-amount--previous, .poly-price__installments, .ui-search-installments, .ui-search-price__original-value"
    ));
    if (!amount && amounts.length) return null;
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
    const text = String(value || "").trim();
    try {
      const url = new URL(text);
      if (/^\/p(?:\/|$)/i.test(url.pathname)) return "";
      const match = url.pathname.match(/(?:^|\/)MLB-?(\d+)(?:\b|[-/])/i);
      return match ? `MLB${match[1]}` : "";
    } catch {
      // Metadata carrega somente o identificador, nao uma URL.
    }
    const match = text.match(/^MLB-?(\d+)$/i);
    return match ? `MLB${match[1]}` : "";
  }

  function metadataItemId(card, link, rawData) {
    const candidates = [
      card.getAttribute("data-item-id"),
      link?.getAttribute("data-item-id"),
      rawData?.item_id,
      rawData?.itemId,
      rawData?.id
    ];
    for (const candidate of candidates) {
      const itemId = parseMlItemId(candidate);
      if (itemId) return itemId;
    }
    return "";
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
