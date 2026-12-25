"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { buildSendPlan } from "@/lib/erp-send-plan";
import { requestErpExport } from "@/lib/erp-export-request";

// Motor compartilhado de envio direto pra um ERP via API (1 produto por vez,
// com log ao vivo). Logica extraida de useBlingExport (que por sua vez veio
// VERBATIM do DashboardProductGrid) e parametrizada por endpoint + nome do ERP,
// pra Bling e Olist usarem o mesmo codigo sem duplicar.
//
// Contrato do endpoint (identico em /api/export/bling-api e /api/export/olist-api):
// - GET  -> { ok, connected, products: [{ id, name, missingImages: string[]|null }] }
//   (todo elegivel por status do projeto; missingImages != null = bloqueado por foto)
// - POST { productId, mode: "update" } -> { ok, name, action: "created"|"updated"|"skipped" }
//                                         | { ok: false, name?, error }
// - POST { finalize: true, applied }   -> { ok } (registra o lote no historico)
// O que o usuario escolheu na confirmacao:
// - "completos": so os que ja tem descricao gerada (comportamento antigo);
// - "todos": inclui os incompletos, que vao pro ERP com "REVISAR" no nome;
// - false: cancelou.
export type ErpSendChoice = "completos" | "todos" | false;

// Dados que o motor precisa de cada produto para separar pai/variacao.
export type ErpExportProduct = {
  id: string;
  originalName: string;
  status?: string | null;
  relationType?: string | null;
  sku?: string | null;
  parentSku?: string | null;
};

// Divisao dos selecionados mostrada na confirmacao.
export type ErpSendBreakdown = {
  completos: number;   // pais/simples prontos (tem descricao)
  incompletos: number; // pais/simples sem descricao -> vao marcados "REVISAR"
  variacoes: number;   // variacoes que viajam DENTRO do payload do pai
  bloqueados: number;  // proibidos: fora do envio nos DOIS modos
};

export type ErpExportApi = {
  sendToErp: (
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
};

export function useErpApiExport(
  products: ErpExportProduct[],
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
      confirm: (msg: ErpSendBreakdown) => Promise<ErpSendChoice>;
      onNotConnected: () => void;
    }
  ) {
    if (!ids.length) return;
    setBulkMsg("");
    let info: { ok?: boolean; connected?: boolean; products?: { id: string; missingImages?: string[] | null }[] };
    try {
      const { response, data } = await requestErpExport(cfg.endpoint, {}, 15_000);
      info = response.ok ? data : { ok: false };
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
    // GET agora devolve TODO produto elegivel por status, com missingImages
    // indicando o motivo do bloqueio - "exportavel" pro plano de envio continua
    // sendo so quem nao tem nada faltando.
    const exportable = new Set((info.products ?? []).filter((p) => !p.missingImages).map((p) => p.id));
    const { completos, incompletos, variacoes, bloqueados } = buildSendPlan(ids, products, exportable);
    if (!completos.length && !incompletos.length) {
      notify(
        bloqueados.length
          ? "Só produtos proibidos selecionados — esses não vão pro ERP."
          : "Só variações selecionadas — elas vão junto quando você envia o produto pai.",
        "err"
      );
      return;
    }

    const choice = await opts.confirm({
      completos: completos.length,
      incompletos: incompletos.length,
      variacoes: variacoes.length,
      bloqueados: bloqueados.length
    });
    if (!choice) return;
    const enviar = choice === "todos" ? [...completos, ...incompletos] : completos;
    if (!enviar.length) {
      notify("Nenhum produto completo pra enviar (gere a descricao primeiro).", "err");
      return;
    }

    setExporting(true);
    setExportLog([]);
    setExportProgress({ done: 0, total: enviar.length });
    const tally = { created: 0, updated: 0, skipped: 0, failed: 0 };
    let unconfirmed = 0;
    let historyWarning = "";
    try {
      for (const id of enviar) {
        const fallbackName = products.find((p) => p.id === id)?.originalName || id;
        try {
          const { response: res, data } = await requestErpExport(cfg.endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ productId: id, mode: "update" })
          });
          if (res.ok && data.ok) {
            if (data.action === "created") tally.created += 1;
            else if (data.action === "updated") tally.updated += 1;
            else tally.skipped += 1;
            setExportLog((prev) => [...prev, { name: data.name || fallbackName, ok: true, action: data.action, warn: data.stockWarning || data.warning }]);
            if (data.action !== "skipped") setExportedNow((prev) => new Set(prev).add(id));
          } else {
            tally.failed += 1;
            if (data.unconfirmed) unconfirmed += 1;
            const error = data.unconfirmed
              ? `Envio sem confirmação. Confira no ${cfg.erpName} antes de reenviar.`
              : data.error || `HTTP ${res.status}`;
            setExportLog((prev) => [...prev, { name: data.name || fallbackName, ok: false, error }]);
          }
        } catch (e) {
          tally.failed += 1;
          unconfirmed += 1;
          const error = `Sem confirmação no ${cfg.erpName}. ${e instanceof Error ? e.message : "Falha de rede."}`;
          setExportLog((prev) => [...prev, { name: fallbackName, ok: false, error }]);
        }
        setExportProgress((prev) => (prev ? { ...prev, done: prev.done + 1 } : prev));
      }
      const total = tally.created + tally.updated;
      if (total > 0) {
        try {
          const { response, data } = await requestErpExport(cfg.endpoint, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ finalize: true, applied: total })
          }, 15_000);
          if (!response.ok || !data.ok) throw new Error("historico indisponivel");
        } catch {
          historyWarning = " Não foi possível confirmar o registro no histórico.";
        }
      }
    } finally {
      setExporting(false);
    }
    const okCount = tally.created + tally.updated;
    if (unconfirmed > 0) {
      notify(`Envio sem confirmação: ${okCount} confirmado(s), ${unconfirmed} sem resposta${tally.failed > unconfirmed ? `, ${tally.failed - unconfirmed} com erro` : ""}. Confira no ${cfg.erpName} antes de reenviar.`, "err");
    } else if (okCount > 0 && tally.failed === 0) {
      notify(`✓ Enviado pro ${cfg.erpName}: ${tally.created} criado(s), ${tally.updated} atualizado(s)${tally.skipped ? `, ${tally.skipped} pulado(s)` : ""}.`, "ok");
    } else if (okCount > 0) {
      notify(`Parcial: ${tally.created} criado(s), ${tally.updated} atualizado(s), ${tally.failed} com erro (ver abaixo).`, "err");
    } else {
      notify(`Nada enviado: ${tally.failed} com erro${tally.skipped ? `, ${tally.skipped} pulado(s)` : ""} (ver abaixo).`, "err");
    }
    if (historyWarning) {
      setBulkMsg((message) => message + historyWarning);
      if (tally.failed === 0) setBulkMsgType("info");
    }
    router.refresh();
  }

  return { sendToErp, exporting, bulkMsg, bulkMsgType, exportLog, exportProgress, exportedNow, notify };
}
