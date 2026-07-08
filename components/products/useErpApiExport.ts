"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Motor compartilhado de envio direto pra um ERP via API (1 produto por vez,
// com log ao vivo). Logica extraida de useBlingExport (que por sua vez veio
// VERBATIM do DashboardProductGrid) e parametrizada por endpoint + nome do ERP,
// pra Bling e Olist usarem o mesmo codigo sem duplicar.
//
// Contrato do endpoint (identico em /api/export/bling-api e /api/export/olist-api):
// - GET  -> { ok, connected, products: [{ id, name }] } (elegiveis do projeto)
// - POST { productId, mode: "update" } -> { ok, name, action: "created"|"updated"|"skipped" }
//                                         | { ok: false, name?, error }
// - POST { finalize: true, applied }   -> { ok } (registra o lote no historico)
export type ErpExportApi = {
  sendToErp: (
    ids: string[],
    opts: {
      confirm: (msg: { eligible: number; ignored: number }) => Promise<boolean>;
      onNotConnected: () => void;
    }
  ) => Promise<void>;
  exporting: boolean;
  bulkMsg: string;
  bulkMsgType: "ok" | "err" | "info";
  exportLog: Array<{ name: string; ok: boolean; action?: string; error?: string }>;
  exportProgress: { done: number; total: number } | null;
  exportedNow: Set<string>;
  notify: (text: string, type?: "ok" | "err" | "info") => void;
};

export function useErpApiExport(
  products: Array<{ id: string; originalName: string }>,
  cfg: { endpoint: string; erpName: string }
): ErpExportApi {
  const router = useRouter();
  const [exporting, setExporting] = useState(false);
  const [bulkMsg, setBulkMsg] = useState("");
  const [bulkMsgType, setBulkMsgType] = useState<"ok" | "err" | "info">("info");
  // Resultado AO VIVO por produto durante o envio + ids ja exportados (badge na hora).
  const [exportLog, setExportLog] = useState<Array<{ name: string; ok: boolean; action?: string; error?: string }>>([]);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);
  const [exportedNow, setExportedNow] = useState<Set<string>>(new Set());

  function notify(text: string, type: "ok" | "err" | "info" = "info") {
    setBulkMsg(text);
    setBulkMsgType(type);
  }

  // Envia os selecionados (que estiverem prontos) DIRETO pro ERP via API, 1 por vez.
  async function sendToErp(
    ids: string[],
    opts: {
      confirm: (msg: { eligible: number; ignored: number }) => Promise<boolean>;
      onNotConnected: () => void;
    }
  ) {
    if (!ids.length) return;
    setBulkMsg("");
    let info: { ok?: boolean; connected?: boolean; products?: { id: string }[] };
    try {
      info = await (await fetch(cfg.endpoint)).json();
    } catch {
      notify(`Falha ao consultar o ${cfg.erpName}.`, "err");
      return;
    }
    if (!info?.ok) {
      notify(`Falha ao consultar o ${cfg.erpName}.`, "err");
      return;
    }
    if (!info.connected) {
      opts.onNotConnected();
      return;
    }
    const exportable = new Set((info.products ?? []).map((p) => p.id));
    const eligible = ids.filter((id) => exportable.has(id));
    if (!eligible.length) {
      notify("Nenhum dos selecionados esta pronto pra exportar (gere a descricao primeiro).", "err");
      return;
    }
    const ignored = ids.length - eligible.length;
    if (!(await opts.confirm({ eligible: eligible.length, ignored }))) return;

    setExporting(true);
    setExportLog([]);
    setExportProgress({ done: 0, total: eligible.length });
    const tally = { created: 0, updated: 0, skipped: 0, failed: 0 };
    for (const id of eligible) {
      const fallbackName = products.find((p) => p.id === id)?.originalName || id;
      try {
        const res = await fetch(cfg.endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ productId: id, mode: "update" })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          if (data.action === "created") tally.created += 1;
          else if (data.action === "updated") tally.updated += 1;
          else tally.skipped += 1;
          setExportLog((prev) => [...prev, { name: data.name || fallbackName, ok: true, action: data.action }]);
          if (data.action !== "skipped") setExportedNow((prev) => new Set(prev).add(id));
        } else {
          tally.failed += 1;
          const error = data.error || `HTTP ${res.status}`;
          setExportLog((prev) => [...prev, { name: data.name || fallbackName, ok: false, error }]);
        }
      } catch (e) {
        tally.failed += 1;
        const error = e instanceof Error ? e.message : "falha de rede";
        setExportLog((prev) => [...prev, { name: fallbackName, ok: false, error }]);
      }
      setExportProgress((prev) => (prev ? { ...prev, done: prev.done + 1 } : prev));
    }
    const total = tally.created + tally.updated;
    if (total > 0) {
      await fetch(cfg.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ finalize: true, applied: total })
      }).catch(() => {});
    }
    setExporting(false);
    const okCount = tally.created + tally.updated;
    if (okCount > 0 && tally.failed === 0) {
      notify(`✓ Enviado pro ${cfg.erpName}: ${tally.created} criado(s), ${tally.updated} atualizado(s)${tally.skipped ? `, ${tally.skipped} pulado(s)` : ""}.`, "ok");
    } else if (okCount > 0) {
      notify(`Parcial: ${tally.created} criado(s), ${tally.updated} atualizado(s), ${tally.failed} com erro (ver abaixo).`, "err");
    } else {
      notify(`Nada enviado: ${tally.failed} com erro${tally.skipped ? `, ${tally.skipped} pulado(s)` : ""} (ver abaixo).`, "err");
    }
    router.refresh();
  }

  return { sendToErp, exporting, bulkMsg, bulkMsgType, exportLog, exportProgress, exportedNow, notify };
}
