const OPPORTUNITY_TRUSTED_ORIGIN = "__TRUTH_OPPORTUNITY_TRUSTED_ORIGIN__";
const OPPORTUNITY_LOCK_KEY = "truthOpportunityActiveLock";
const catalogReads = new Map();
let opportunityMutex = Promise.resolve();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;

  if (message.type === "truth-catalog-search" || message.type === "truth-catalog-stop") {
    if (!meetingSender(sender) || !safeId(message.requestId)) return false;
    const sourceId = sender.tab.id;
    const current = catalogReads.get(sourceId);
    if (message.type === "truth-catalog-stop") {
      if (current?.requestId === message.requestId) current.cancelled = true;
      sendResponse({ok:true});
      return false;
    }
    if (!validMlSearchUrl(message.searchUrl) || (current && !current.cancelled)) return false;
    const token = {requestId:message.requestId, cancelled:false};
    catalogReads.set(sourceId, token);
    searchMeetingOffers(message.searchUrl,sourceId,token)
      .catch(() => ({ok:false}))
      .then(result => {
        if (catalogReads.get(sourceId) === token) catalogReads.delete(sourceId);
        sendResponse(result);
      });
    return true;
  }

  if (message.type === "truth-meeting-search") {
    if (!meetingSender(sender) || !validMlSearchUrl(message.searchUrl)) return false;
    searchMeetingOffers(message.searchUrl, sender.tab.id)
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: "Não foi possível ler a busca. Confira a aba do Mercado Livre." }));
    return true;
  }

  if (message.type === "truth-opportunity-register") {
    const registration = opportunityRegistration(message, sender);
    if (!registration) return false;
    withOpportunityMutex(() => registerOpportunityFlow(registration))
      .then((response) => sendResponse(response))
      .catch(() => sendResponse(opportunityFailure("Nao foi possivel registrar o fluxo.")));
    return true;
  }

  if (message.type === "truth-opportunity-resume") {
    const context = opportunitySender(sender);
    if (!context || Object.keys(message).length !== 1) return false;
    withOpportunityMutex(() => resumeOpportunityFlow(context))
      .then((response) => sendResponse(response))
      .catch(() => sendResponse(opportunityFailure("Nao foi possivel retomar o fluxo.")));
    return true;
  }

  if (message.type === "truth-opportunity-submit") {
    const request = opportunityRequest(message);
    const context = opportunitySender(sender, message.sourceUrl);
    if (!request || !context) return false;
    submitOpportunity(request, context, sendResponse);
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
    "photoEvidenceHash", "prerequisiteHash", "profileConfirmationHash", "projectId",
    "queryIndex", "queryText", "sourceUrl", "token", "type", "userId"
  ].sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) return null;
  if (
    !safeId(message.flowId) || !safeId(message.itemId) || !safeId(message.batchId) ||
    !safeId(message.projectId) || !safeId(message.userId) ||
    !contentHash(message.photoEvidenceHash) || !contentHash(message.profileConfirmationHash) ||
    !contentHash(message.prerequisiteHash) ||
    typeof message.token !== "string" || !message.token || /\s/.test(message.token) ||
    !Number.isInteger(message.queryIndex) || message.queryIndex < 0 || message.queryIndex > 4 ||
    typeof message.queryText !== "string" || !message.queryText || message.queryText.length > 200 ||
    typeof message.capturedAt !== "string" || !Number.isFinite(Date.parse(message.capturedAt)) ||
    !Array.isArray(message.cards) || message.cards.length === 0 || message.cards.length > 60 || !message.cards.every(validOpportunityCard) ||
    !validOpportunityCallback(message.callbackUrl, message.itemId) ||
    !validMlSearchUrl(message.sourceUrl)
  ) return null;
  return {
    token: message.token,
    callbackUrl: message.callbackUrl,
    body: {
      flowId: message.flowId,
      itemId: message.itemId,
      batchId: message.batchId,
      projectId: message.projectId,
      userId: message.userId,
      photoEvidenceHash: message.photoEvidenceHash,
      profileConfirmationHash: message.profileConfirmationHash,
      prerequisiteHash: message.prerequisiteHash,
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
    !Number.isFinite(card.price) || card.price < 0 || card.price > 1000000 ||
    !Number.isInteger(card.position) || card.position <= 0 || card.position > 60 ||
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

function contentHash(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function opportunityRegistration(message, sender) {
  if (Object.keys(message).sort().join("\0") !== ["target", "type"].sort().join("\0")) return null;
  const target = validOpportunityTarget(message.target);
  const context = opportunitySender(sender);
  if (!target || !context) return null;
  return { target, context };
}

function validOpportunityTarget(target) {
  if (!target || typeof target !== "object" || Array.isArray(target)) return null;
  const keys = Object.keys(target).sort();
  const expected = [
    "batchId", "callbackUrl", "expiresAt", "flowId", "itemId", "photoEvidenceHash",
    "prerequisiteHash", "profileConfirmationHash", "projectId", "queries", "token", "userId"
  ].sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) return null;
  if (
    !safeId(target.flowId) || !safeId(target.itemId) || !safeId(target.batchId) ||
    !safeId(target.projectId) || !safeId(target.userId) ||
    !contentHash(target.photoEvidenceHash) || !contentHash(target.profileConfirmationHash) ||
    !contentHash(target.prerequisiteHash) || typeof target.token !== "string" ||
    !target.token || /\s/.test(target.token) || !Number.isInteger(target.expiresAt) ||
    !validOpportunityCallback(target.callbackUrl, target.itemId) ||
    !Array.isArray(target.queries) || target.queries.length < 3 || target.queries.length > 5
  ) return null;
  if (!target.queries.every((query, index) =>
    query && typeof query === "object" && !Array.isArray(query) &&
    Object.keys(query).sort().join("\0") === ["index", "text"].sort().join("\0") &&
    query.index === index && typeof query.text === "string" && query.text.length > 0 && query.text.length <= 200
  )) return null;
  return target;
}

function opportunitySender(sender, submittedSourceUrl) {
  if (
    !sender || sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
    !sender.tab || !Number.isInteger(sender.tab.id) || typeof sender.tab.url !== "string" ||
    typeof sender.url !== "string"
  ) return null;
  const tabUrl = canonicalMlSearchUrl(sender.tab.url);
  const frameUrl = canonicalMlSearchUrl(sender.url);
  if (!tabUrl || frameUrl !== tabUrl) return null;
  if (submittedSourceUrl !== undefined && canonicalMlSearchUrl(submittedSourceUrl) !== tabUrl) return null;
  return { tabId: sender.tab.id, sourceUrl: tabUrl };
}

function canonicalMlSearchUrl(value) {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" || url.hostname !== "lista.mercadolivre.com.br" ||
      url.username || url.password || url.pathname.length <= 1
    ) return null;
    const decodedPath = decodeURIComponent(url.pathname).normalize("NFC").replace(/\/+$/, "");
    return `${url.origin}${decodedPath || "/"}`;
  } catch {
    return null;
  }
}

function expectedOpportunitySearchUrl(queryText) {
  return canonicalMlSearchUrl(
    `https://lista.mercadolivre.com.br/${encodeURIComponent(queryText.trim()).replace(/%20/g, "-")}`
  );
}

function withOpportunityMutex(operation) {
  const result = opportunityMutex.then(operation, operation);
  opportunityMutex = result.then(() => undefined, () => undefined);
  return result;
}

async function registerOpportunityFlow({ target, context }) {
  const active = (await chrome.storage.local.get(OPPORTUNITY_LOCK_KEY))[OPPORTUNITY_LOCK_KEY];
  const now = Math.floor(Date.now() / 1000);
  if (target.expiresAt <= now) return opportunityFailure("O fluxo expirou.");
  if (active?.flowId === target.flowId) {
    const stateKey = `truthOpportunity:${target.flowId}`;
    const state = (await chrome.storage.local.get(stateKey))[stateKey];
    if (
      active.tabId !== context.tabId || active.expiresAt <= now || !state ||
      JSON.stringify(state.target) !== JSON.stringify(target) ||
      expectedOpportunitySearchUrl(target.queries[active.queryIndex]?.text || "") !== context.sourceUrl
    ) return opportunityFailure("Este fluxo ja pertence a outra aba.");
    return { ok: true, body: { index: active.queryIndex } };
  }
  if (expectedOpportunitySearchUrl(target.queries[0].text) !== context.sourceUrl) {
    return opportunityFailure("A pagina nao corresponde a primeira consulta.");
  }
  if (active?.flowId) await chrome.storage.local.remove(`truthOpportunity:${active.flowId}`);
  const lock = {
    flowId: target.flowId,
    tabId: context.tabId,
    queryIndex: 0,
    expiresAt: target.expiresAt,
    inFlight: false
  };
  await chrome.storage.local.set({
    [OPPORTUNITY_LOCK_KEY]: lock,
    [`truthOpportunity:${target.flowId}`]: { target, index: 0 }
  });
  return { ok: true, body: { index: 0 } };
}

async function resumeOpportunityFlow(context) {
  const active = (await chrome.storage.local.get(OPPORTUNITY_LOCK_KEY))[OPPORTUNITY_LOCK_KEY];
  if (!active?.flowId || active.tabId !== context.tabId || active.expiresAt <= Math.floor(Date.now() / 1000)) {
    return opportunityFailure("Nenhum fluxo ativo nesta aba.");
  }
  const stateKey = `truthOpportunity:${active.flowId}`;
  const state = (await chrome.storage.local.get(stateKey))[stateKey];
  if (!state?.target || expectedOpportunitySearchUrl(state.target.queries[active.queryIndex]?.text || "") !== context.sourceUrl) {
    return opportunityFailure("A pagina nao corresponde ao fluxo ativo.");
  }
  return { ok: true, body: { target: state.target, index: active.queryIndex } };
}

async function submitOpportunity(request, context, sendResponse) {
  const claim = await withOpportunityMutex(async () => {
    const active = (await chrome.storage.local.get(OPPORTUNITY_LOCK_KEY))[OPPORTUNITY_LOCK_KEY];
    if (!active?.flowId || active.flowId !== request.body.flowId || active.tabId !== context.tabId ||
      active.queryIndex !== request.body.queryIndex || active.inFlight ||
      active.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    const stateKey = `truthOpportunity:${active.flowId}`;
    const state = (await chrome.storage.local.get(stateKey))[stateKey];
    const target = state?.target;
    const query = target?.queries?.[active.queryIndex];
    if (!target || !query || query.text !== request.body.queryText ||
      expectedOpportunitySearchUrl(query.text) !== context.sourceUrl ||
      target.callbackUrl !== request.callbackUrl || target.token !== request.token ||
      !sameOpportunityIdentity(target, request.body)) return null;
    const locked = { ...active, inFlight: true };
    await chrome.storage.local.set({ [OPPORTUNITY_LOCK_KEY]: locked });
    return { lock: locked, stateKey, target };
  });
  if (!claim) {
    sendResponse(opportunityFailure("Fluxo inativo, duplicado ou divergente."));
    return;
  }

  let callbackBody = {};
  let succeeded = false;
  try {
    const response = await fetch(request.callbackUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${request.token}`
      },
      body: JSON.stringify(request.body)
    });
    callbackBody = await response.json().catch(() => ({}));
    succeeded = response.ok;
  } catch {
    succeeded = false;
  }

  const completion = await withOpportunityMutex(async () => {
    const current = (await chrome.storage.local.get(OPPORTUNITY_LOCK_KEY))[OPPORTUNITY_LOCK_KEY];
    if (!sameOpportunityLease(current, claim.lock)) return { stale: true };
    if (!succeeded) {
      await chrome.storage.local.set({ [OPPORTUNITY_LOCK_KEY]: { ...current, inFlight: false } });
      return { failed: true };
    }
    const nextIndex = current.queryIndex + 1;
    const completed = nextIndex >= claim.target.queries.length;
    if (completed) {
      await chrome.storage.local.remove([OPPORTUNITY_LOCK_KEY, claim.stateKey]);
    } else {
      await chrome.storage.local.set({
        [OPPORTUNITY_LOCK_KEY]: { ...current, queryIndex: nextIndex, inFlight: false },
        [claim.stateKey]: { target: claim.target, index: nextIndex }
      });
    }
    return { nextIndex, completed };
  });
  if (completion.stale) {
    sendResponse(opportunityFailure("O fluxo foi substituido antes da conclusao."));
  } else if (completion.failed) {
    sendResponse(opportunityFailure("Falha ao enviar a captura. Tente novamente nesta mesma busca."));
  } else {
    sendResponse({ ok: true, body: { ...callbackBody, nextIndex: completion.nextIndex, completed: completion.completed } });
  }
}

function sameOpportunityIdentity(target, body) {
  return target.flowId === body.flowId && target.itemId === body.itemId &&
    target.batchId === body.batchId && target.projectId === body.projectId &&
    target.userId === body.userId && target.photoEvidenceHash === body.photoEvidenceHash &&
    target.profileConfirmationHash === body.profileConfirmationHash &&
    target.prerequisiteHash === body.prerequisiteHash;
}

function sameOpportunityLease(current, expected) {
  return current && current.flowId === expected.flowId && current.tabId === expected.tabId &&
    current.queryIndex === expected.queryIndex && current.expiresAt === expected.expiresAt &&
    current.inFlight === true;
}

function opportunityFailure(error) {
  return { ok: false, error };
}

// Uma requisição fica vinculada às duas abas, sem token no link ou estado global de captura.
function meetingSender(sender) {
  if (sender?.id !== chrome.runtime.id || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id)) return false;
  try {
    const url = new URL(sender.url);
    const local = /^http:\/\/(localhost|127\.0\.0\.1):300[01]$/;
    const dev = local.test(OPPORTUNITY_TRUSTED_ORIGIN) || OPPORTUNITY_TRUSTED_ORIGIN.startsWith("__");
    return url.origin === sender.origin && /^\/pre-venda\/?$/.test(url.pathname) &&
      (url.origin === OPPORTUNITY_TRUSTED_ORIGIN || (dev && local.test(url.origin)));
  } catch {
    return false;
  }
}

// O ML normaliza a caixa e os acentos da busca depois de carregar a lista.
function sameMeetingSearch(current, expected) {
  if (!validMlSearchUrl(current)) return false;
  try {
    const term = url => decodeURIComponent(new URL(url).pathname).normalize("NFC").toLowerCase().replace(/\/+$/, "");
    return term(current) === term(expected);
  } catch {
    return false;
  }
}

async function searchMeetingOffers(searchUrl, sourceId, batch) {
  const tab = await chrome.tabs.create({ url: searchUrl, active: !batch, openerTabId: sourceId });
  let activated = false;
  try {
    const until = Date.now() + 45000;
    let cards = [];
    while (!batch?.cancelled && Date.now() < until) {
      // Durante carregamento ou redirecionamento o content script ainda não está disponível.
      const reply = await chrome.tabs.sendMessage(tab.id, { type: "truth-meeting-read", searchUrl }, { frameId: 0 })
        .catch(() => null);
      if (reply?.blocked) return {ok:false, blocked:true, error:"O Mercado Livre limitou a busca. Confira o acesso antes de tentar novamente."};
      if (reply?.differentSearch) break;
      if (reply?.cards?.length) {
        cards = reply.cards;
        break;
      }
      // Em alguns perfis o ML só renderiza os anúncios com a aba visível.
      // Nunca mudar o foco se o vendedor saiu da pré-venda.
      if (batch && !activated && !batch.cancelled && Date.now() >= until - 39000) {
        const source = await chrome.tabs.get(sourceId).catch(() => null);
        const current = await chrome.tabs.get(tab.id).catch(() => null);
        if (!source || !current) break;
        if (source.active && !current.active && sameMeetingSearch(current.pendingUrl || current.url, searchUrl)) {
          await chrome.tabs.update(tab.id, {active:true});
          activated = true;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 400));
      if (!(await chrome.tabs.get(tab.id).catch(() => null))) break;
    }
    if (!cards.length) return { ok: false, error: "Nenhum anúncio lido. Confira a busca no Mercado Livre ou informe o preço." };
    // Não tomar o foco se o vendedor já tiver ido para outra aba.
    if (!batch && (await chrome.tabs.get(tab.id).catch(() => null))?.active) {
      await chrome.tabs.update(sourceId, {active: true}).catch(() => null);
    }
    return { ok: true, cards };
  } finally {
    if (batch) {
      // Preservar a aba se o usuário a escolheu ou mudou de página.
      const current = await chrome.tabs.get(tab.id).catch(() => null);
      if (current && sameMeetingSearch(current.pendingUrl || current.url, searchUrl)) {
        if (activated && current.active) await chrome.tabs.update(sourceId, {active:true}).catch(() => null);
        if (!current.active || activated) await chrome.tabs.remove(tab.id).catch(() => {});
      }
    }
  }
}
