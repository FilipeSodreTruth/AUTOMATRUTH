"use client";

import { useProductSheetDownload } from "@/components/products/useProductSheetDownload";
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
  const { downloadSheet, downloadingSheet } = useProductSheetDownload("/api/export/bling", "bling.csv", erp.notify, true);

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
