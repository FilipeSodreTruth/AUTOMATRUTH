"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Exportacao pro Bling (planilha CSV + envio direto via API, 1 por vez, com log
// ao vivo por produto). Logica extraida VERBATIM de
// components/dashboard/DashboardProductGrid.tsx (linhas 74-87, 120-234).
// Diferencas de contrato (sem window.confirm):
// - opts.confirm({ eligible, ignored }) substitui o window.confirm da linha 178;
// - opts.onNotConnected() substitui o confirm + redirect da linha 168 (o caller
//   decide abrir /api/bling/oauth/start).
export function useBlingExport(products: Array<{ id: string; originalName: string }>): {
  downloadSheet: (ids: string[]) => Promise<void>;
  sendToBling: (
    ids: string[],
    opts: {
      confirm: (msg: { eligible: number; ignored: number }) => Promise<boolean>;
      onNotConnected: () => void;
    }
  ) => Promise<void>;
  downloadingSheet: boolean;
  exporting: boolean;
  bulkMsg: string;
  bulkMsgType: "ok" | "err" | "info";
  exportLog: Array<{ name: string; ok: boolean; action?: string; error?: string }>;
  exportProgress: { done: number; total: number } | null;
  exportedNow: Set<string>;
  notify: (text: string, type?: "ok" | "err" | "info") => void;
} {
  const router = useRouter();
  const [downloadingSheet, setDownloadingSheet] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [bulkMsg, setBulkMsg] = useState("");
  const [bulkMsgType, setBulkMsgType] = useState<"ok" | "err" | "info">("info");
  const [, setExportErrors] = useState<string[]>([]);
  // Resultado AO VIVO por produto durante o envio + ids ja exportados (badge na hora).
  const [exportLog, setExportLog] = useState<Array<{ name: string; ok: boolean; action?: string; error?: string }>>([]);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);
  const [exportedNow, setExportedNow] = useState<Set<string>>(new Set());

  function notify(text: string, type: "ok" | "err" | "info" = "info") {
    setBulkMsg(text);
    setBulkMsgType(type);
  }

  // Baixa a planilha do Bling SO dos produtos selecionados (e prontos).
  async function downloadSheet(ids: string[]) {
    if (!ids.length) return;
    setDownloadingSheet(true);
    setBulkMsg("");
    try {
      const res = await fetch("/api/export/bling", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids })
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
      notify(error instanceof Error ? error.message : "Falha ao baixar a planilha.", "err");
    } finally {
      setDownloadingSheet(false);
    }
  }

  // Envia os selecionados (que estiverem prontos) DIRETO pro Bling via API, 1 por vez.
  async function sendToBling(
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
      info = await (await fetch("/api/export/bling-api")).json();
    } catch {
      notify("Falha ao consultar o Bling.", "err");
      return;
    }
    if (!info?.ok) {
      notify("Falha ao consultar o Bling.", "err");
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
    setExportErrors([]);
    setExportLog([]);
    setExportProgress({ done: 0, total: eligible.length });
    const tally = { created: 0, updated: 0, skipped: 0, failed: 0 };
    const errs: string[] = [];
    for (const id of eligible) {
      const fallbackName = products.find((p) => p.id === id)?.originalName || id;
      try {
        const res = await fetch("/api/export/bling-api", {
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
          errs.push(`${data.name || fallbackName}: ${error}`);
          setExportLog((prev) => [...prev, { name: data.name || fallbackName, ok: false, error }]);
        }
      } catch (e) {
        tally.failed += 1;
        const error = e instanceof Error ? e.message : "falha de rede";
        errs.push(`${fallbackName}: ${error}`);
        setExportLog((prev) => [...prev, { name: fallbackName, ok: false, error }]);
      }
      setExportProgress((prev) => (prev ? { ...prev, done: prev.done + 1 } : prev));
    }
    setExportErrors(errs);
    const total = tally.created + tally.updated;
    if (total > 0) {
      await fetch("/api/export/bling-api", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ finalize: true, applied: total })
      }).catch(() => {});
    }
    setExporting(false);
    const okCount = tally.created + tally.updated;
    if (okCount > 0 && tally.failed === 0) {
      notify(`✓ Enviado pro Bling: ${tally.created} criado(s), ${tally.updated} atualizado(s)${tally.skipped ? `, ${tally.skipped} pulado(s)` : ""}.`, "ok");
    } else if (okCount > 0) {
      notify(`Parcial: ${tally.created} criado(s), ${tally.updated} atualizado(s), ${tally.failed} com erro (ver abaixo).`, "err");
    } else {
      notify(`Nada enviado: ${tally.failed} com erro${tally.skipped ? `, ${tally.skipped} pulado(s)` : ""} (ver abaixo).`, "err");
    }
    router.refresh();
  }

  return {
    downloadSheet,
    sendToBling,
    downloadingSheet,
    exporting,
    bulkMsg,
    bulkMsgType,
    exportLog,
    exportProgress,
    exportedNow,
    notify
  };
}
