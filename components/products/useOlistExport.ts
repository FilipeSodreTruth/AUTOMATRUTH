"use client";

import { useProductSheetDownload } from "@/components/products/useProductSheetDownload";
import { useErpApiExport, type ErpExportProduct, type ErpSendBreakdown, type ErpSendChoice } from "@/components/products/useErpApiExport";

// Exportacao pro Olist ERP (Tiny) via API, 1 produto por vez, com log ao vivo.
// Mesmo motor do Bling (useErpApiExport): /api/export/olist-api tem o MESMO
// contrato de /api/export/bling-api (GET elegiveis+connected; POST por produto;
// POST finalize). Diferencas ficam so no endpoint e no nome exibido.
export function useOlistExport(products: ErpExportProduct[]): {
  downloadSheet: (ids: string[]) => Promise<void>;
  downloadingSheet: boolean;
  sendToOlist: (
    ids: string[],
    opts: {
      confirm: (msg: ErpSendBreakdown) => Promise<ErpSendChoice>;
      onNotConnected: () => void;
    }
  ) => Promise<void>;
  exporting: boolean;
  bulkMsg: string;
  bulkMsgType: "ok" | "err" | "info";
  exportLog: Array<{ name: string; ok: boolean; action?: string; error?: string; warn?: string }>;
  exportProgress: { done: number; total: number } | null;
  exportedNow: Set<string>;
  notify: (text: string, type?: "ok" | "err" | "info") => void;
} {
  const erp = useErpApiExport(products, { endpoint: "/api/export/olist-api", erpName: "Olist" });
  const sheet = useProductSheetDownload("/api/products/sheet-export", "olist.csv", erp.notify);
  return {
    ...sheet,
    sendToOlist: erp.sendToErp,
    exporting: erp.exporting,
    bulkMsg: erp.bulkMsg,
    bulkMsgType: erp.bulkMsgType,
    exportLog: erp.exportLog,
    exportProgress: erp.exportProgress,
    exportedNow: erp.exportedNow,
    notify: erp.notify
  };
}
