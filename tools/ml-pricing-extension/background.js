chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "truth-pricing-submit") return false;

  fetch(message.callbackUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      productResultId: message.productResultId,
      competitors: message.competitors || []
    })
  })
    .then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error || `App retornou HTTP ${response.status}`);
      }
      sendResponse({ ok: true, body });
    })
    .catch((error) => {
      sendResponse({ ok: false, error: error instanceof Error ? error.message : "Falha ao enviar resultados." });
    });

  return true;
});
