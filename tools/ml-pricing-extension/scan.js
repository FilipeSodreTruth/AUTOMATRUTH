// Serviço de captura da varredura de mercado: recebe uma URL de busca do Mercado
// Livre, abre numa aba de fundo, le os cards e devolve.
//
// A extensao NAO orquestra a rodada. Quem percorre a fila e a propria pagina do
// AutomaTruth, que ja esta autenticada por sessao - assim nao existe token de
// extensao pra emitir, guardar e rotacionar, e o operador acompanha o progresso
// na tela em vez de num log escondido. A extensao entra so onde ela e
// insubstituivel: enxergar a pagina do ML com IP residencial, que e o que a API
// nega (/sites/MLB/search responde 403 pra esta aplicacao).
//
// Carregado pelo background.js via importScripts.

/* global chrome, OPPORTUNITY_TRUSTED_ORIGIN */
"use strict";

// Aba que nao respondeu nesse tempo e desistida. O item volta pra fila do
// servidor pelo lease - nada se perde.
const SCAN_TIMEOUT_ABA_MS = 45_000;

async function capturarBuscaNaAba(searchUrl) {
  let url;
  try {
    url = new URL(searchUrl);
  } catch {
    throw new Error("URL invalida");
  }
  // Trava de destino: a extensao so abre busca do Mercado Livre. Sem isto, uma
  // pagina comprometida na origem confiavel poderia usar a extensao pra abrir
  // qualquer site com a sessao do operador.
  if (url.protocol !== "https:" || !/(^|\.)mercadolivre\.com\.br$/i.test(url.hostname)) {
    throw new Error("a varredura so abre busca do Mercado Livre");
  }

  const aba = await chrome.tabs.create({ url: url.toString(), active: false });
  try {
    return await new Promise((resolve, reject) => {
      const prazo = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(aoAtualizar);
        reject(new Error("tempo esgotado ao ler a busca"));
      }, SCAN_TIMEOUT_ABA_MS);

      const aoAtualizar = (tabId, info) => {
        if (tabId !== aba.id || info.status !== "complete") return;
        chrome.tabs.onUpdated.removeListener(aoAtualizar);
        chrome.tabs.sendMessage(aba.id, { type: "truth-scan-collect" })
          .then((resposta) => { clearTimeout(prazo); resolve(resposta?.cards || []); })
          .catch((erro) => { clearTimeout(prazo); reject(erro); });
      };
      chrome.tabs.onUpdated.addListener(aoAtualizar);
    });
  } finally {
    await chrome.tabs.remove(aba.id).catch(() => {});
  }
}

// Gatilho vindo do AutomaTruth, repassado pelo scan-bridge.js. A origem e
// validada contra a MESMA constante do fluxo de oportunidades - nenhum site
// aleatorio abre abas no navegador do operador.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "truth-scan-capture") return undefined;

  const origemConfiavel =
    sender?.id === chrome.runtime.id &&
    typeof sender?.origin === "string" &&
    OPPORTUNITY_TRUSTED_ORIGIN &&
    sender.origin === OPPORTUNITY_TRUSTED_ORIGIN;
  if (!origemConfiavel) {
    sendResponse({ ok: false, error: "origem nao autorizada" });
    return true;
  }

  capturarBuscaNaAba(message.searchUrl)
    .then((cards) => sendResponse({ ok: true, cards }))
    .catch((erro) => sendResponse({ ok: false, error: erro.message }));
  return true; // resposta assincrona
});
