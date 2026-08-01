const OPPORTUNITY_TRUSTED_ORIGIN = "__TRUTH_OPPORTUNITY_TRUSTED_ORIGIN__";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return false;

  if (message.type === "truth-opportunity-submit") {
    const request = opportunityRequest(message);
    if (!request) return false;
    postCallback(request.callbackUrl, request.body, sendResponse, {
      authorization: `Bearer ${message.token}`
    });
    return true;
  }

  let body = null;
  if (message.type === "truth-pricing-submit") {
    body = {
      productResultId: message.productResultId,
      competitors: message.competitors || []
    };
  } else if (message.type === "truth-ml-competitors-submit") {
    body = {
      flowId: message.flowId,
      selections: message.selections || []
    };
  } else if (message.type === "truth-ml-competitors-refresh") {
    body = {
      flowId: message.flowId,
      mlItemId: message.mlItemId,
      price: typeof message.price === "number" ? message.price : null,
      available: message.available === true,
      captureStatus: message.captureStatus,
      rawData: message.rawData ?? null
    };
  } else if (message.type === "truth-curation-submit") {
    body = {
      productReviewId: message.productReviewId,
      title: message.title || "",
      link: message.link || "",
      description: message.description || "",
      attributes: message.attributes || [],
      thumbnail: message.thumbnail || "",
      searchCandidates: message.searchCandidates || [],
      chosenPermalink: message.chosenPermalink || ""
    };
  } else if (message.type === "truth-source-submit") {
    // Secao capturada de QUALQUER site (produto sem anuncio no ML). Cai no mesmo
    // endpoint de curadoria; sem candidatos da busca, so a fonte selecionada.
    body = {
      productReviewId: message.productReviewId,
      title: message.title || "",
      link: message.link || "",
      description: message.description || "",
      attributes: message.attributes || [],
      thumbnail: message.thumbnail || "",
      images: message.images || [],
      searchCandidates: [],
      chosenPermalink: ""
    };
  }
  if (!body) return false;

  postCallback(message.callbackUrl, body, sendResponse);
  return true;
});

function postCallback(callbackUrl, body, sendResponse, extraHeaders = {}) {
  fetch(callbackUrl, {
    method: "POST",
    headers: { "content-type": "application/json", ...extraHeaders },
    body: JSON.stringify(body)
  })
    .then(async (response) => {
      const responseBody = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(responseBody.error || `App retornou HTTP ${response.status}`);
      }
      sendResponse({ ok: true, body: responseBody });
    })
    .catch((error) => {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : "Falha ao enviar resultados." });
    });

}

function opportunityRequest(message) {
  const keys = Object.keys(message).sort();
  const expected = [
    "batchId", "callbackUrl", "capturedAt", "cards", "flowId", "itemId",
    "projectId", "queryIndex", "queryText", "sourceUrl", "token", "type", "userId"
  ].sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) return null;
  if (
    !safeId(message.flowId) || !safeId(message.itemId) || !safeId(message.batchId) ||
    !safeId(message.projectId) || !safeId(message.userId) ||
    typeof message.token !== "string" || !message.token || /\s/.test(message.token) ||
    !Number.isInteger(message.queryIndex) || message.queryIndex < 0 || message.queryIndex > 4 ||
    typeof message.queryText !== "string" || !message.queryText || message.queryText.length > 200 ||
    typeof message.capturedAt !== "string" || !Number.isFinite(Date.parse(message.capturedAt)) ||
    !Array.isArray(message.cards) || message.cards.length > 60 || !message.cards.every(validOpportunityCard) ||
    !validOpportunityCallback(message.callbackUrl, message.itemId) ||
    !validMlSearchUrl(message.sourceUrl)
  ) return null;
  return {
    callbackUrl: message.callbackUrl,
    body: {
      flowId: message.flowId,
      itemId: message.itemId,
      batchId: message.batchId,
      projectId: message.projectId,
      userId: message.userId,
      queryIndex: message.queryIndex,
      queryText: message.queryText,
      sourceUrl: message.sourceUrl,
      capturedAt: message.capturedAt,
      cards: message.cards
    }
  };
}

function validOpportunityCard(card) {
  if (!card || typeof card !== "object" || Array.isArray(card)) return false;
  const keys = Object.keys(card).sort();
  const expected = [
    "catalogListing", "freeShipping", "fullShipping", "id", "permalink", "position",
    "price", "rawText", "sellerId", "sponsored", "title"
  ].sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) return false;
  if (
    !/^MLB\d{1,20}$/.test(card.id) || typeof card.title !== "string" ||
    !card.title || card.title.length > 300 || typeof card.price !== "number" ||
    !Number.isFinite(card.price) || card.price < 0 || !Number.isInteger(card.position) || card.position <= 0 ||
    !opportunityTriState(card.sponsored) || !opportunityTriState(card.catalogListing) ||
    !opportunityTriState(card.fullShipping) || !opportunityTriState(card.freeShipping) ||
    !(card.sellerId === null || /^\d{1,30}$/.test(card.sellerId)) ||
    typeof card.rawText !== "string" || card.rawText.length > 2000
  ) return false;
  try {
    const url = new URL(card.permalink);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && url.username === "" && url.password === "" && url.hash === "" &&
      (host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br"));
  } catch {
    return false;
  }
}

function opportunityTriState(value) {
  return value === null || typeof value === "boolean";
}

function validOpportunityCallback(value, itemId) {
  try {
    const url = new URL(value);
    return OPPORTUNITY_TRUSTED_ORIGIN &&
      url.origin === OPPORTUNITY_TRUSTED_ORIGIN &&
      url.username === "" && url.password === "" && url.search === "" && url.hash === "" &&
      url.pathname === `/api/opportunities/items/${encodeURIComponent(itemId)}/browser-capture`;
  } catch {
    return false;
  }
}

function validMlSearchUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "lista.mercadolivre.com.br" &&
      url.username === "" && url.password === "" && url.search === "" && url.hash === "" &&
      url.pathname.length > 1;
  } catch {
    return false;
  }
}

function safeId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,191}$/.test(value);
}
