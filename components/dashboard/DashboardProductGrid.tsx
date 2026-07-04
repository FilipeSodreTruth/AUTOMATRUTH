"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownUp, Check, Download, ExternalLink, Filter, ImageOff, Loader2, Pencil, Send, Trash2, Wand2, X } from "lucide-react";
import { AiGeneration, MercadoLivreCandidate, ProductReview, ReviewDecision } from "@prisma/client";
import { ConfidenceBadge, StatusBadge, scorePercent } from "@/components/Badges";
import { Chip } from "@/components/hud";
import type { Tone } from "@/lib/hud";
import { fromJsonString } from "@/lib/json";
import { ProductPhotoGptButton } from "@/components/ProductPhotoGptButton";
import { Button, LinkButton, Textarea } from "@/components/ui";
import { candidateImageUrls } from "@/lib/candidate-media";
import { resolveCandidateMainLink } from "@/lib/ml-links";

type ProductWithDecision = ProductReview & {
  decisions?: Array<ReviewDecision & { candidate: MercadoLivreCandidate | null }>;
  candidates?: MercadoLivreCandidate[];
  aiGenerations?: AiGeneration[];
  images?: Array<{ status: string }>;
};

// Categoria de imagem do produto (para o filtro do dashboard).
function imageCategory(product: ProductWithDecision): "own" | "approved" | "review" | "generating" | "none" {
  if (product.useOwnImages || fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim()).length) return "own";
  const visible = (product.images ?? []).filter((i) => i.status !== "rejected");
  const approved = visible.filter((i) => i.status === "approved").length;
  const pending = visible.filter((i) => i.status === "pending_review").length;
  const generating = visible.filter((i) => i.status === "generating").length;
  if (approved >= 4) return "approved";
  if (pending > 0 || approved > 0) return "review";
  if (generating > 0) return "generating";
  return "none";
}

function imageMatches(product: ProductWithDecision, filter: string) {
  if (filter === "all") return true;
  const c = imageCategory(product);
  if (filter === "gerada") return c === "review" || c === "approved" || c === "generating";
  if (filter === "review") return c === "review";
  if (filter === "approved") return c === "approved";
  if (filter === "none") return c === "none";
  if (filter === "own") return c === "own";
  return true;
}

// Status da geracao de imagens (robo Codex) por produto. Rejeitadas nao contam
// (voltam pra fila do robo). Espelha a contagem da galeria do produto.
function imageBadge(images?: Array<{ status: string }>): { text: string; tone: Tone } {
  const visible = (images ?? []).filter((i) => i.status !== "rejected");
  const generating = visible.filter((i) => i.status === "generating").length;
  const generated = visible.filter((i) => i.status === "approved" || i.status === "pending_review").length;
  const approved = visible.filter((i) => i.status === "approved").length;
  if (generating > 0) return { text: `Imagens: gerando (${generated}/4)`, tone: "info" };
  if (generated === 0) return { text: "Imagens: nenhuma", tone: "muted" };
  if (approved >= 4) return { text: "Imagens: 4/4 aprovadas", tone: "ok" };
  if (approved > 0) return { text: `Imagens: ${approved}/4 aprovadas`, tone: "warn" };
  return { text: `Imagens: ${generated}/4 a revisar`, tone: "warn" };
}

export function DashboardProductGrid({ products }: { products: ProductWithDecision[] }) {
  const router = useRouter();
  const [activeModalId, setActiveModalId] = useState<string | null>(null);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [aiAdjusting, setAiAdjusting] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, { titleSeo: string; descriptionHtml: string }>>({});
  const [instructions, setInstructions] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, { type: "success" | "error"; text: string }>>({});
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [cloneOverrides, setCloneOverrides] = useState<Record<string, boolean>>({});
  const [shareDescOverrides, setShareDescOverrides] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [downloadingSheet, setDownloadingSheet] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [bulkMsg, setBulkMsg] = useState("");
  const [bulkMsgType, setBulkMsgType] = useState<"ok" | "err" | "info">("info");
  const [exportErrors, setExportErrors] = useState<string[]>([]);
  // Resultado AO VIVO por produto durante o envio + ids ja exportados (badge na hora).
  const [exportLog, setExportLog] = useState<Array<{ name: string; ok: boolean; action?: string; error?: string }>>([]);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);
  const [exportedNow, setExportedNow] = useState<Set<string>>(new Set());

  function notify(text: string, type: "ok" | "err" | "info" = "info") {
    setBulkMsg(text);
    setBulkMsgType(type);
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function deleteSelected() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    if (!window.confirm(`Excluir ${ids.length} produto(s) selecionado(s)? Candidatos, textos e imagens vao junto. So afeta este projeto e NAO tem como desfazer.`)) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/curation/products/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao excluir.");
      setSelectedIds(new Set());
      router.refresh();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Falha ao excluir.");
    } finally {
      setDeleting(false);
    }
  }

  // Baixa a planilha do Bling SO dos produtos selecionados (e prontos).
  async function downloadSheet() {
    const ids = [...selectedIds];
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
  async function sendToBling() {
    const ids = [...selectedIds];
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
      if (window.confirm("Bling nao esta conectado. Abrir a conexao agora?")) window.location.href = "/api/bling/oauth/start";
      return;
    }
    const exportable = new Set((info.products ?? []).map((p) => p.id));
    const eligible = ids.filter((id) => exportable.has(id));
    if (!eligible.length) {
      notify("Nenhum dos selecionados esta pronto pra exportar (gere a descricao primeiro).", "err");
      return;
    }
    const ignored = ids.length - eligible.length;
    if (!window.confirm(`Enviar ${eligible.length} produto(s) pro Bling? Cria os novos e ATUALIZA os existentes (mesmo SKU), com as imagens aprovadas.${ignored ? `\n\n${ignored} selecionado(s) ainda nao estao prontos e serao ignorados.` : ""}`)) return;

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

  async function toggleClone(productId: string, next: boolean) {
    setCloneOverrides((prev) => ({ ...prev, [productId]: next }));
    const res = await fetch(`/api/products/${productId}/clone-parent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cloneParentData: next })
    });
    if (!res.ok) {
      setCloneOverrides((prev) => ({ ...prev, [productId]: !next })); // reverte se falhar
      return;
    }
    // Re-renderiza a lista: clonar=Sim esconde as variacoes; Nao mostra de novo.
    router.refresh();
  }

  async function toggleShareDescription(productId: string, next: boolean) {
    setShareDescOverrides((prev) => ({ ...prev, [productId]: next }));
    const res = await fetch(`/api/products/${productId}/share-parent-description`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ shareParentDescription: next })
    });
    if (!res.ok) {
      setShareDescOverrides((prev) => ({ ...prev, [productId]: !next })); // reverte se falhar
      return;
    }
    router.refresh();
  }
  // Ordem padrao: confirmado -> texto gerado -> ML pulado -> pendente (clique no cabecalho inverte).
  // none = ordem natural da planilha (padrao); asc/desc = ordenar por status.
  const [statusSort, setStatusSort] = useState<"none" | "asc" | "desc">("none");
  // Filtro de status (estilo Notion): status nesta lista ficam ESCONDIDOS.
  const [hiddenStatuses, setHiddenStatuses] = useState<string[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  // Filtro por estado das imagens (ortogonal ao status de texto/curadoria).
  // Inicializa pelo ?img= da URL (botao "Revisar fotos" -> ?img=review).
  const searchParams = useSearchParams();
  const IMG_FILTERS = ["all", "gerada", "review", "approved", "none", "own"];
  const imgParam = searchParams.get("img");
  const [imageFilter, setImageFilter] = useState(imgParam && IMG_FILTERS.includes(imgParam) ? imgParam : "all");
  // Mantem sincronizado se o ?img= mudar (ex.: clicar "Revisar fotos" estando ja no dashboard).
  useEffect(() => {
    if (imgParam && IMG_FILTERS.includes(imgParam)) setImageFilter(imgParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imgParam]);

  // Status presentes na lista (com contagem), na ordem do grid.
  const statusList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of products) {
      const status = statusOverrides[product.id] ?? product.status;
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => statusOrderRank(a[0]) - statusOrderRank(b[0]));
  }, [products, statusOverrides]);

  // Remove de hiddenStatuses os status que nao existem mais (ex.: depois que uma
  // acao muda o status do ultimo produto daquele tipo). Sem isso o filtro ficava
  // "travado": o funil azul com contagem errada e o status sumido do dropdown,
  // entao nao dava mais pra desmarcar/filtrar.
  useEffect(() => {
    const present = new Set(statusList.map(([status]) => status));
    setHiddenStatuses((prev) => {
      const pruned = prev.filter((status) => present.has(status));
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [statusList]);

  function toggleStatus(status: string) {
    setHiddenStatuses((prev) => (prev.includes(status) ? prev.filter((item) => item !== status) : [...prev, status]));
  }

  const sortedProducts = useMemo(() => {
    const hidden = new Set(hiddenStatuses);
    const filtered = [...products]
      .filter((product) => !hidden.has(statusOverrides[product.id] ?? product.status))
      .filter((product) => imageMatches(product, imageFilter));
    // "none" = ordem natural da planilha (pai seguido das suas variacoes). O
    // usuario pode ordenar por status clicando no cabecalho.
    if (statusSort === "none") return filtered;
    return filtered.sort((a, b) => {
      const rankA = statusOrderRank(statusOverrides[a.id] ?? a.status);
      const rankB = statusOrderRank(statusOverrides[b.id] ?? b.status);
      return statusSort === "asc" ? rankA - rankB : rankB - rankA;
    });
  }, [products, statusOverrides, statusSort, hiddenStatuses, imageFilter]);

  const initialDrafts = useMemo(() => {
    const map: Record<string, { titleSeo: string; descriptionHtml: string }> = {};
    for (const product of products) {
      const ai = product.aiGenerations?.[0];
      map[product.id] = {
        titleSeo: ai?.titleSeo ?? "",
        descriptionHtml: htmlToPlainText(ai?.descriptionHtml ?? "")
      };
    }
    return map;
  }, [products]);

  function getDraft(productId: string) {
    return drafts[productId] ?? initialDrafts[productId] ?? { titleSeo: "", descriptionHtml: "" };
  }

  function setDraft(productId: string, patch: Partial<{ titleSeo: string; descriptionHtml: string }>) {
    const current = getDraft(productId);
    setDrafts((prev) => ({ ...prev, [productId]: { ...current, ...patch } }));
  }

  function setInstruction(productId: string, value: string) {
    setInstructions((prev) => ({ ...prev, [productId]: value }));
  }

  async function saveManualAi(productId: string) {
    const draft = getDraft(productId);
    setSaving((prev) => ({ ...prev, [productId]: true }));
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Salvando texto..." } }));
    const descriptionHtml = plainTextToHtml(draft.descriptionHtml);
    const response = await fetch(`/api/products/${productId}/ai-manual`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ titleSeo: draft.titleSeo, descriptionHtml })
    });
    if (!response.ok) {
      setMessages((prev) => ({ ...prev, [productId]: { type: "error", text: "Falha ao salvar texto." } }));
      setSaving((prev) => ({ ...prev, [productId]: false }));
      return;
    }
    setSaving((prev) => ({ ...prev, [productId]: false }));
    setStatusOverrides((prev) => ({ ...prev, [productId]: "ai_generated" }));
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Texto salvo." } }));
  }

  async function approveText(productId: string) {
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Aprovando texto..." } }));
    const response = await fetch(`/api/products/${productId}/ai-approval`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "ai_approved" })
    });
    if (!response.ok) {
      setMessages((prev) => ({ ...prev, [productId]: { type: "error", text: "Falha ao aprovar texto." } }));
      return;
    }
    setStatusOverrides((prev) => ({ ...prev, [productId]: "ai_approved" }));
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Texto aprovado." } }));
    setActiveModalId(null);
  }

  async function applyAiAdjustment(productId: string) {
    const draft = getDraft(productId);
    const instruction = instructions[productId] ?? "";
    setAiAdjusting((prev) => ({ ...prev, [productId]: true }));
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Aplicando ajuste com IA..." } }));
    const response = await fetch(`/api/products/${productId}/generate-ai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operatorInstruction: instruction || "Ajustar o texto atual mantendo os dados confirmados.",
        currentTitleSeo: draft.titleSeo,
        currentDescriptionHtml: plainTextToHtml(draft.descriptionHtml)
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      setMessages((prev) => ({ ...prev, [productId]: { type: "error", text: data.error || "Falha ao aplicar ajuste com IA." } }));
      setAiAdjusting((prev) => ({ ...prev, [productId]: false }));
      return;
    }
    setDraft(productId, {
      titleSeo: data.titleSeo ?? draft.titleSeo,
      descriptionHtml: htmlToPlainText(data.descriptionHtml ?? plainTextToHtml(draft.descriptionHtml))
    });
    setStatusOverrides((prev) => ({ ...prev, [productId]: "ai_generated" }));
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Ajuste aplicado." } }));
    setAiAdjusting((prev) => ({ ...prev, [productId]: false }));
  }

  return (
    <div id="grid-produtos" className="overflow-hidden rounded-[14px] border shadow-soft" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5" style={{ borderColor: "var(--line)" }}>
        <span className="text-xs font-medium" style={{ color: "var(--muted)" }}>Imagens:</span>
        <select
          value={imageFilter}
          onChange={(event) => setImageFilter(event.target.value)}
          className="rounded-md border px-2 py-1 text-xs font-medium"
          style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
        >
          <option value="all">Todas</option>
          <option value="gerada">Com IA gerada</option>
          <option value="review">IA a revisar</option>
          <option value="approved">IA aprovada (4/4)</option>
          <option value="none">Sem imagem</option>
          <option value="own">Minhas fotos</option>
        </select>
        {imageFilter !== "all" && (
          <span className="text-xs" style={{ color: "var(--muted)" }}>{sortedProducts.length} produto(s)</span>
        )}
        {selectedIds.size > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium" style={{ color: "var(--muted)" }}>{selectedIds.size} selecionado(s)</span>
            <button type="button" onClick={() => setSelectedIds(new Set())} className="text-xs hover:underline" style={{ color: "var(--muted)" }}>
              limpar
            </button>
            <Button variant="secondary" onClick={downloadSheet} disabled={downloadingSheet || exporting}>
              {downloadingSheet ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Baixar planilha ({selectedIds.size})
            </Button>
            <Button onClick={sendToBling} disabled={exporting || downloadingSheet}>
              {exporting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Enviar pro Bling ({selectedIds.size})
            </Button>
            <Button variant="danger" onClick={deleteSelected} disabled={deleting}>
              {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Excluir ({selectedIds.size})
            </Button>
          </div>
        )}
      </div>
      {bulkMsg && (
        <p
          className="border-b px-4 py-2 text-xs font-semibold"
          style={{
            borderColor: bulkMsgType === "ok" ? "var(--ok)" : bulkMsgType === "err" ? "var(--danger)" : "var(--line)",
            background:
              bulkMsgType === "ok"
                ? "color-mix(in srgb, var(--ok) 12%, transparent)"
                : bulkMsgType === "err"
                  ? "color-mix(in srgb, var(--danger) 12%, transparent)"
                  : "var(--panel)",
            color: bulkMsgType === "ok" ? "var(--ok)" : bulkMsgType === "err" ? "var(--danger)" : "var(--ink)"
          }}
        >
          {bulkMsg}
        </p>
      )}
      {exportProgress && (
        <div className="border-b px-4 py-2" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
          <div className="flex items-center justify-between text-xs font-semibold" style={{ color: "var(--ink)" }}>
            <span>{exporting ? "Enviando pro Bling..." : "Envio concluído"}</span>
            <span>{exportProgress.done}/{exportProgress.total}</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div
              className="h-full transition-all"
              style={{ width: `${exportProgress.total ? (exportProgress.done / exportProgress.total) * 100 : 0}%`, background: "var(--neon)" }}
            />
          </div>
          {exportLog.length > 0 && (
            <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-xs">
              {exportLog.map((r, i) => (
                <li key={i} style={{ color: r.ok ? "var(--ok)" : "var(--danger)" }}>
                  {r.ok ? "✓" : "✗"} <span className="font-medium">{r.name}</span>
                  {r.ok ? (
                    <span style={{ color: "var(--muted)" }}> — {r.action === "created" ? "criado" : r.action === "updated" ? "atualizado" : "pulado"}</span>
                  ) : (
                    <span className="break-words"> — {r.error}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="overflow-auto">
        <table className="w-full min-w-[1000px] text-left text-sm">
          <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }}>
            <tr>
              <th className="w-10 px-3 py-3">
                <input
                  type="checkbox"
                  aria-label="Selecionar todos"
                  checked={sortedProducts.length > 0 && sortedProducts.every((p) => selectedIds.has(p.id))}
                  ref={(el) => {
                    if (el) el.indeterminate = selectedIds.size > 0 && !sortedProducts.every((p) => selectedIds.has(p.id));
                  }}
                  onChange={(e) => setSelectedIds(e.target.checked ? new Set(sortedProducts.map((p) => p.id)) : new Set())}
                />
              </th>
              <th className="px-4 py-3">Produto</th>
              <th className="px-4 py-3">Identificacao</th>
              <th className="relative px-4 py-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className={`inline-flex items-center gap-1 uppercase hover:text-[color:var(--ink)] ${statusSort !== "none" ? "text-[color:var(--green-text)]" : "text-[color:var(--muted)]"}`}
                    title={
                      statusSort === "none"
                        ? "Ordem da planilha (clique para ordenar por status)"
                        : statusSort === "asc"
                          ? "Ordem: confirmado -> gerado -> pulado -> pendente (clique para inverter)"
                          : "Ordem: pendente -> pulado -> gerado -> confirmado (clique para voltar a ordem da planilha)"
                    }
                    onClick={() => setStatusSort((value) => (value === "none" ? "asc" : value === "asc" ? "desc" : "none"))}
                  >
                    Status <ArrowDownUp size={13} />
                  </button>
                  <button
                    type="button"
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${hiddenStatuses.length ? "text-[color:var(--green-text)]" : "text-[color:var(--muted)] hover:text-[color:var(--ink)]"}`}
                    style={hiddenStatuses.length ? { background: "color-mix(in srgb, var(--neon) 14%, transparent)" } : undefined}
                    title="Filtrar quais status aparecem"
                    onClick={() => setFilterOpen((value) => !value)}
                  >
                    <Filter size={13} />
                    {hiddenStatuses.length > 0 && <span className="text-[10px] font-bold">{statusList.length - hiddenStatuses.length}</span>}
                  </button>
                </div>
                {filterOpen && (
                  <>
                    <button className="fixed inset-0 z-20 cursor-default" aria-hidden onClick={() => setFilterOpen(false)} />
                    <div className="absolute left-2 top-full z-30 mt-1 w-64 rounded-[10px] border p-2 shadow-xl" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
                      <div className="flex items-center justify-between px-2 pb-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>Mostrar status</span>
                        {hiddenStatuses.length > 0 && (
                          <button type="button" className="text-xs font-medium hover:underline" style={{ color: "var(--green-text)" }} onClick={() => setHiddenStatuses([])}>
                            Todos
                          </button>
                        )}
                      </div>
                      <div className="max-h-72 overflow-auto">
                        {statusList.map(([status, count]) => (
                          <label key={status} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 normal-case hover:bg-[color:var(--line)]">
                            <input
                              type="checkbox"
                              className="h-4 w-4"
                              style={{ accentColor: "var(--neon)" }}
                              checked={!hiddenStatuses.includes(status)}
                              onChange={() => toggleStatus(status)}
                            />
                            <StatusBadge status={status} />
                            <span className="ml-auto text-xs" style={{ color: "var(--muted)" }}>{count}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </th>
              <th className="px-4 py-3">Confianca</th>
              <th className="px-4 py-3">Anuncio sugerido</th>
              <th className="px-4 py-3">Texto</th>
              <th className="sticky right-0 z-20 px-4 py-3 text-right shadow-[-6px_0_6px_-6px_rgba(0,0,0,.35)]" style={{ background: "var(--panel)" }}>Acao</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--line)]">
            {sortedProducts.map((product) => {
              const latestDecision = product.decisions?.[0];
              const linkedCandidate = latestDecision?.candidate ?? product.candidates?.[0] ?? null;
              const photoCandidate = latestDecision?.candidate ?? null;
              const linkedTitle = linkedCandidate?.title || linkedCandidate?.name || "Nenhum anuncio confirmado";
              const linkedUrl = linkedCandidate ? resolveCandidateMainLink(linkedCandidate) : "";
              const imageUrl = resolveCandidateImage(linkedCandidate);
              // Foto do USUARIO (a que ele subiu): foto manual da aba Descricao ou
              // "Ja tenho minhas fotos". Mostrada no grid pra reconhecer o produto.
              const ownPhotos = fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim());
              const myPhoto = product.manualPhotoUrl?.trim() ? product.manualPhotoUrl : ownPhotos[0] || "";
              const ai = product.aiGenerations?.[0];
              const effectiveStatus = statusOverrides[product.id] ?? product.status;
              const hasAi = Boolean(ai?.titleSeo || ai?.descriptionHtml);
              const aiBadgeLabel = ai?.status === "ai_approved" || effectiveStatus === "ai_approved" ? "Texto aprovado" : "Texto gerado";
              const showAiBadge = hasAi && !["ai_generated", "ai_approved"].includes(effectiveStatus);
              const draft = getDraft(product.id);
              const message = messages[product.id];
              const photoImageUrls = candidateImageUrls(photoCandidate);
              const photoDisabledReason = !photoCandidate
                ? "Vincule um anuncio antes de criar foto no GPT."
                : photoImageUrls.length === 0
                  ? "O anuncio vinculado nao tem fotos disponiveis."
                  : !draft.descriptionHtml.trim()
                    ? "Gere ou salve a descricao antes de criar foto no GPT."
                    : "";

              return (
                <tr
                  key={product.id}
                  className="group align-top hover:bg-[color:var(--line)]"
                  style={selectedIds.has(product.id) ? { background: "color-mix(in srgb, var(--neon) 10%, transparent)" } : undefined}
                >
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${product.originalName}`}
                      checked={selectedIds.has(product.id)}
                      onChange={() => toggleSelect(product.id)}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-start gap-2.5">
                      {myPhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={myPhoto} alt="" title="Sua foto do produto" className="h-11 w-11 shrink-0 rounded-md border object-cover" style={{ borderColor: "var(--line)" }} />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-dashed" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                          <ImageOff size={15} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <Link className="font-semibold hover:underline" style={{ color: "var(--ink)" }} href={`/products/${product.id}`}>
                          {product.originalName}
                        </Link>
                        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{product.relationType ?? product.productType ?? "-"}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3" style={{ color: "var(--ink)" }}>
                    <p>SKU {product.sku ?? "-"}</p>
                    <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>GTIN {product.gtin ?? "-"}</p>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1.5">
                      <StatusBadge status={effectiveStatus} />
                      {product.status === "prohibited" && product.prohibitedMarketplaces && (
                        <span className="text-xs font-semibold" style={{ color: "var(--danger)" }}>{product.prohibitedMarketplaces.split(",").join(" e ")}</span>
                      )}
                      {showAiBadge && <Chip tone="ok">{aiBadgeLabel}</Chip>}
                      {(product.blingExportedAt || exportedNow.has(product.id)) && (
                        <span title={product.blingExportedAt ? `Exportado pro Bling em ${new Date(product.blingExportedAt).toLocaleString("pt-BR")}` : "Exportado pro Bling agora"}>
                          <Chip tone="info">✓ Exportado pro Bling</Chip>
                        </span>
                      )}
                      {(() => {
                        const img = imageBadge(product.images);
                        return <Chip tone={img.tone}>{img.text}</Chip>;
                      })()}
                      {product.relationType === "parent" && (() => {
                        const clone = cloneOverrides[product.id] ?? Boolean(product.cloneParentData);
                        const shareDesc = shareDescOverrides[product.id] ?? Boolean(product.shareParentDescription);
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleClone(product.id, !clone)}
                              title="Define a coluna 'Clonar dados do pai' do export Bling para as variacoes deste produto"
                              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
                              style={
                                clone
                                  ? { borderColor: "color-mix(in srgb, var(--neon) 40%, transparent)", background: "color-mix(in srgb, var(--neon) 12%, transparent)", color: "var(--green-text)" }
                                  : { borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }
                              }
                            >
                              <span className="inline-block h-2 w-2 rounded-full" style={{ background: clone ? "var(--neon)" : "var(--muted)" }} />
                              Clonar dados do pai: {clone ? "Sim" : "Não"}
                            </button>
                            {/* So faz sentido quando NAO clona (clonando, a variacao ja herda tudo do pai). */}
                            {!clone && (
                              <button
                                type="button"
                                onClick={() => toggleShareDescription(product.id, !shareDesc)}
                                title="Variacoes usam a descricao do pai no export Bling - assim so precisam gerar foto (nao geram descricao propria)"
                                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
                                style={
                                  shareDesc
                                    ? { borderColor: "color-mix(in srgb, var(--neon) 40%, transparent)", background: "color-mix(in srgb, var(--neon) 12%, transparent)", color: "var(--green-text)" }
                                    : { borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }
                                }
                              >
                                <span className="inline-block h-2 w-2 rounded-full" style={{ background: shareDesc ? "var(--neon)" : "var(--muted)" }} />
                                Usar descrição do pai nas variações: {shareDesc ? "Sim" : "Não"}
                              </button>
                            )}
                          </>
                        );
                      })()}
                      {message && <span className="text-xs font-medium" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <ConfidenceBadge level={product.confidenceLevel} title={confidenceReason(product)} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex max-w-[240px] items-center gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
                        {imageUrl ? <img className="h-full w-full object-cover" src={imageUrl} alt="" /> : <ImageOff size={16} style={{ color: "var(--muted)" }} />}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-medium" style={{ color: "var(--ink)" }}>{linkedTitle}</p>
                        {linkedUrl ? (
                          <a className="mt-1 inline-flex items-center gap-1 text-xs font-medium hover:underline" style={{ color: "var(--green-text)" }} href={linkedUrl} target="_blank" rel="noreferrer">
                            <ExternalLink size={12} /> Abrir
                          </a>
                        ) : (
                          <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Sem link</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {hasAi ? (
                      <button className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium hover:bg-[color:var(--line)]" style={{ borderColor: "var(--line)", color: "var(--ink)" }} onClick={() => setActiveModalId(product.id)}>
                        <Pencil size={13} /> Editar
                      </button>
                    ) : (
                      <span className="text-xs" style={{ color: "var(--muted)" }}>Pendente</span>
                    )}
                  </td>
                  <td
                    className="sticky right-0 px-4 py-3 text-right shadow-[-6px_0_6px_-6px_rgba(0,0,0,.35)]"
                    style={{ background: selectedIds.has(product.id) ? "color-mix(in srgb, var(--neon) 10%, var(--panel))" : "var(--panel)" }}
                  >
                    <LinkButton href={`/products/${product.id}`}>{linkedCandidate ? "Trocar" : "Revisar"}</LinkButton>
                  </td>
                  {activeModalId === product.id && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,.6)" }}>
                <div className="max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-[14px] border shadow-xl" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
                  <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
                    <h3 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>{product.originalName}</h3>
                    <button className="inline-flex h-9 w-9 items-center justify-center rounded-md border hover:bg-[color:var(--line)]" style={{ borderColor: "var(--line)" }} onClick={() => setActiveModalId(null)} aria-label="Fechar modal">
                      <X size={18} />
                    </button>
                  </div>
                  <div className="p-5">
                      <p className="mb-2 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Titulo SEO</p>
                      <Textarea
                        value={draft.titleSeo}
                        onChange={(event) => setDraft(product.id, { titleSeo: event.target.value })}
                        className="mb-4 min-h-[90px] w-full text-base"
                      />
                      <p className="mb-2 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Descricao em texto normal</p>
                      <Textarea
                        value={draft.descriptionHtml}
                        onChange={(event) => setDraft(product.id, { descriptionHtml: event.target.value })}
                        className="min-h-[360px] w-full text-sm"
                      />
                      <p className="mb-2 mt-4 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Instrucao para ajuste com IA</p>
                      <Textarea
                        value={instructions[product.id] ?? ""}
                        onChange={(event) => setInstruction(product.id, event.target.value)}
                        placeholder="Ex.: encurtar titulo, deixar mais comercial, remover informacao sem confirmacao..."
                        className="min-h-[96px] w-full text-sm"
                      />
                      <div className="mt-4 flex gap-2">
                        <Button onClick={() => saveManualAi(product.id)} disabled={saving[product.id]}>
                          {saving[product.id] ? "Salvando..." : "Atualizar e salvar"}
                        </Button>
                        <Button onClick={() => applyAiAdjustment(product.id)} disabled={aiAdjusting[product.id]}>
                          {aiAdjusting[product.id] ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
                          {aiAdjusting[product.id] ? "Ajustando..." : "Aplicar ajuste"}
                        </Button>
                        {hasAi && (
                          <Button variant="secondary" onClick={() => approveText(product.id)}>
                            <Check size={16} /> Aprovar texto
                          </Button>
                        )}
                        <ProductPhotoGptButton
                          productTitle={draft.titleSeo || product.originalName}
                          description={draft.descriptionHtml}
                          candidateId={photoCandidate?.id}
                          imageUrls={photoImageUrls}
                          marketplaceUrl={photoCandidate ? resolveCandidateMainLink(photoCandidate) : ""}
                          disabledReason={photoDisabledReason}
                        />
                        <Button variant="secondary" onClick={() => setActiveModalId(null)}>Fechar</Button>
                      </div>
                      {message && <p className="mt-3 text-sm font-medium" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</p>}
                  </div>
                </div>
              </div>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {products.length === 0 ? (
        <div className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto encontrado.</div>
      ) : sortedProducts.length === 0 ? (
        <div className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto com os status selecionados no filtro.</div>
      ) : null}
    </div>
  );
}

// Posicao de cada status na ordem do grid: confirmado/fonte definida primeiro,
// depois texto gerado/aprovado, ML pulado e por fim pendentes (proibidos no fim).
function statusOrderRank(status: string) {
  if (["confirmed", "manual_source", "visual_reference", "partial_reference"].includes(status)) return 1;
  if (["ai_pending", "ai_generated", "ai_approved", "ready_to_export", "exported", "ai_rejected"].includes(status)) return 2;
  if (["ignored_ml", "variation_no_ml"].includes(status)) return 3;
  if (["pending_review", "reviewing"].includes(status)) return 4;
  if (status === "prohibited") return 5;
  return 4;
}

// Tooltip do badge de confianca: score do candidato escolhido + conflitos/alertas legiveis.
function confidenceReason(product: ProductWithDecision) {
  const candidate = product.decisions?.[0]?.candidate ?? product.candidates?.[0];
  const conflicts = fromJsonString<string[]>(candidate?.conflicts, []);
  const warnings = fromJsonString<string[]>(candidate?.warnings, []);
  const lines: string[] = [];
  if (product.scoreChosen !== null && product.scoreChosen !== undefined) {
    lines.push(`Score de similaridade: ${scorePercent(product.scoreChosen)}%`);
  }
  for (const conflict of Array.isArray(conflicts) ? conflicts : []) lines.push(`Conflito: ${reasonLabel(conflict)}`);
  for (const warning of Array.isArray(warnings) ? warnings : []) lines.push(`Alerta: ${reasonLabel(warning)}`);
  if (lines.length <= 1 && scorePercent(product.scoreChosen) < 65) {
    lines.push("Nenhum candidato suficientemente parecido com o nome da planilha.");
  }
  return lines.join("\n") || "Sem detalhes registrados.";
}

function reasonLabel(code: string) {
  const labels: Record<string, string> = {
    marca_conflitante: "marca da planilha diferente da marca do anuncio",
    gtin_conflitante: "GTIN da planilha diferente do GTIN do anuncio",
    nome_com_baixa_similaridade: "titulo do anuncio pouco parecido com o nome da planilha"
  };
  return labels[code] ?? code;
}

function resolveCandidateImage(candidate?: MercadoLivreCandidate | null) {
  if (!candidate) return "";
  if (candidate.imageUrl) return candidate.imageUrl;
  try {
    const pictures = candidate.pictures ? JSON.parse(candidate.pictures) : [];
    const first = Array.isArray(pictures) ? pictures[0] : null;
    if (typeof first === "string") return first;
    if (first && typeof first === "object") {
      return String((first as Record<string, unknown>).secure_url || (first as Record<string, unknown>).url || "");
    }
  } catch {
    return "";
  }
  return "";
}

function htmlToPlainText(value: string) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<p[^>]*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function plainTextToHtml(value: string) {
  const escaped = String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const withBreaks = escaped.replace(/\n/g, "<br>");
  return `<p>${withBreaks}</p>`;
}
