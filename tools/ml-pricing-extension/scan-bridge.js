// Ponte entre a pagina do AutomaTruth e o servico de captura da varredura.
// So repassa a mensagem; quem valida a origem e o background (scan.js), contra a
// mesma constante de origem confiavel do fluxo de oportunidades.
(() => {
  "use strict";

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const dados = event.data;
    // A pagina pode montar DEPOIS do anuncio inicial; o ping deixa ela perguntar.
    if (dados?.type === "truth-scan-ping") {
      window.postMessage({ type: "truth-scan-ready" }, window.origin);
      return;
    }
    if (dados?.type !== "truth-scan-capture" || typeof dados.requestId !== "string") return;

    const responder = (resposta) =>
      window.postMessage({ type: "truth-scan-result", requestId: dados.requestId, ...resposta }, window.origin);

    chrome.runtime
      .sendMessage({ type: "truth-scan-capture", searchUrl: dados.searchUrl })
      .then((resposta) => responder(resposta || { ok: false, error: "sem resposta da extensao" }))
      .catch((erro) => responder({ ok: false, error: erro?.message || "falha ao falar com a extensao" }));
  });

  // Sinaliza presenca: a tela usa pra decidir se mostra o botao de varredura.
  window.postMessage({ type: "truth-scan-ready" }, window.origin);
})();
