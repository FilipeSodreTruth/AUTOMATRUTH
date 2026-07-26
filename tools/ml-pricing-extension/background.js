chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return false;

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

  fetch(message.callbackUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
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

  return true;
});
