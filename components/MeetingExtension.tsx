"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, Puzzle } from "lucide-react";

export function MeetingExtension() {
  const ref = useRef<HTMLDetailsElement>(null);
  const [installed, setInstalled] = useState("");
  const [legacy, setLegacy] = useState(false);
  const [latest, setLatest] = useState("");
  useEffect(() => {
    const root = document.documentElement;
    const detect = () => {
      setInstalled(root.dataset.truthVendas || "");
      setLegacy(Boolean(root.dataset.truthCapture));
    };
    detect();
    const observer = new MutationObserver(detect);
    observer.observe(root, { attributes: true, attributeFilter: ["data-truth-vendas", "data-truth-capture"] });
    const open = () => {
      if (location.hash === "#extensao-vendas" && ref.current) ref.current.open = true;
    };
    open();
    window.addEventListener("hashchange", open);
    return () => {
      observer.disconnect();
      window.removeEventListener("hashchange", open);
    };
  }, []);
  useEffect(() => {
    if (!installed) return;
    const controller = new AbortController();
    fetch("/api/extension/download?version=1", { signal: controller.signal })
      .then((response) => response.json())
      .then((info) => setLatest(info.version || ""))
      .catch(() => {});
    return () => controller.abort();
  }, [installed]);
  const update = latest && latest.localeCompare(installed, "en", {numeric:true}) > 0;
  return (
    <details id="extensao-vendas" ref={ref} className="group scroll-mt-5 rounded-card border border-line bg-panel text-sm">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3">
        <Puzzle size={16} className="text-muted" />
        <strong>Truth Vendas</strong>
        <span className="text-muted">{installed ? "Versão " + installed + " instalada" : "Instalar no Chrome"}</span>
        {installed && update && <span className="text-warn">Atualização disponível · {latest}</span>}
        {legacy && <span className="text-warn">Remova a antiga Truth Capture</span>}
        <ChevronDown size={16} className="ml-auto group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t border-line p-4 leading-relaxed">
        <p>Pesquise concorrentes do Mercado Livre por produto ou por catálogo. Você pode simular margens sem instalar a extensão.</p>
        <a href="/api/extension/download" className="inline-flex items-center gap-2 rounded-control bg-ink px-4 py-2 font-semibold text-panel">
          <Download size={16} /> Baixar última versão (.zip)
        </a>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Extraia o ZIP em Documentos. No Windows, clique com o botão direito e escolha <strong>Extrair Tudo</strong>. No Mac, clique duas vezes.</li>
          <li>No Chrome, digite <code className="select-all">chrome://extensions</code> na barra de endereço. Se a Truth Capture estiver instalada, remova-a.</li>
          <li>Ative <strong>Modo do desenvolvedor</strong>. Clique em <strong>Carregar sem compactação</strong> e selecione a pasta <strong>truth-vendas</strong> que contém <code>manifest.json</code>. Mantenha a pasta no computador.</li>
          <li>Recarregue a Pré-venda e confira a versão instalada acima. Digite o nome do produto e escolha <strong>Concorrência → Importar anúncios</strong>. Para um catálogo, use <strong>Pesquisar concorrentes</strong>.</li>
        </ol>
        <p className="text-muted"><strong>Para atualizar</strong>, baixe novamente pelo mesmo botão e substitua os arquivos na mesma pasta. Em <code>chrome://extensions</code>, clique em <strong>Recarregar</strong> na Truth Vendas. Recarregue também esta página.</p>
      </div>
    </details>
  );
}
