"use client";

import { useState } from "react";
import { useErpApiExport, type ErpExportProduct, type ErpSendBreakdown, type ErpSendChoice } from "@/components/products/useErpApiExport";

// Exportacao pro Bling (planilha CSV + envio direto via API, 1 por vez, com log
// ao vivo por produto). O envio via API mora no motor compartilhado
// useErpApiExport (mesmo contrato do Olist); aqui fica so a planilha CSV.
// Diferencas de contrato (sem window.confirm):
// - opts.confirm({ eligible, ignored }) substitui o window.confirm antigo;
// - opts.onNotConnected() substitui o confirm + redirect (o caller decide
//   abrir /api/bling/oauth/start).
export function useBlingExport(products: ErpExportProduct[]): {
  downloadSheet: (ids: string[]) => Promise<void>;
  sendToBling: (
    ids: string[],
    opts: {
      confirm: (msg: ErpSendBreakdown) => Promise<ErpSendChoice>;
      onNotConnected: () => void;
    }
  ) => Promise<void>;
  downloadingSheet: boolean;
  exporting: boolean;
  bulkMsg: string;
  bulkMsgType: "ok" | "err" | "info";
  exportLog: Array<{ name: string; ok: boolean; action?: string; error?: string; warn?: string }>;
  exportProgress: { done: number; total: number } | null;
  exportedNow: Set<string>;
  notify: (text: string, type?: "ok" | "err" | "info") => void;
} {
  const erp = useErpApiExport(products, { endpoint: "/api/export/bling-api", erpName: "Bling" });
  const [downloadingSheet, setDownloadingSheet] = useState(false);

  // Baixa todos os selecionados para edição externa, com as fotos aprovadas
  // disponíveis. Linhas sem fotos continuam na planilha com esse campo vazio.
  async function downloadSheet(ids: string[]) {
    if (!ids.length) return;
    setDownloadingSheet(true);
    erp.notify("", "info");
    try {
      const res = await fetch("/api/export/bling", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids, allowIncompleteImages: true })
      });
      if (!res.ok) throw new Error((await res.text()) || "Falha ao gerar a planilha.");
      const blob = await res.blob();
      const dispo = res.headers.get("content-disposition") || "";
      const fileName = dispo.match(/filename="?([^"]+)"?/)?.[1] || "bling.csv";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      erp.notify(error instanceof Error ? error.message : "Falha ao baixar a planilha.", "err");
    } finally {
      setDownloadingSheet(false);
    }
  }

  return {
    downloadSheet,
    sendToBling: erp.sendToErp,
    downloadingSheet,
    exporting: erp.exporting,
    bulkMsg: erp.bulkMsg,
    bulkMsgType: erp.bulkMsgType,
    exportLog: erp.exportLog,
    exportProgress: erp.exportProgress,
    exportedNow: erp.exportedNow,
    notify: erp.notify
  };
}
