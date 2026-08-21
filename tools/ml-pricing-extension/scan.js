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
const SCAN_TIMEOUT_ABA_MS = 40_000;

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
    // POLLING em vez de esperar o evento onUpdated "complete".
    //
    // A versao anterior registrava o listener DEPOIS do tabs.create, e uma aba de
    // fundo pode terminar de carregar antes disso - o evento passava e o listener
    // esperava pra sempre, ate estourar o timeout. Era falha garantida em busca
    // que responde rapido. Perguntar de novo em vez de esperar um evento unico
    // tambem cobre o content script que ainda nao terminou de injetar: enquanto
    // ele nao existe, sendMessage rejeita, e a gente so tenta outra vez.
    const inicio = Date.now();
    let ultimoErro = null;
    while (Date.now() - inicio < SCAN_TIMEOUT_ABA_MS) {
      try {
        const resposta = await chrome.tabs.sendMessage(aba.id, { type: "truth-scan-collect" });
        if (resposta?.ok) return resposta.cards || [];
        ultimoErro = resposta?.error || "resposta sem cards";
      } catch (erro) {
        // "Receiving end does not exist" = content script ainda nao injetou.
        ultimoErro = erro?.message || String(erro);
      }
      await new Promise((r) => setTimeout(r, 600));
    }
    throw new Error(`a pagina de busca nao respondeu em ${Math.round(SCAN_TIMEOUT_ABA_MS / 1000)}s (${ultimoErro})`);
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
