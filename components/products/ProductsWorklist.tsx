"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownUp, Check, Download, ImageOff, Loader2, Pencil, ScanBarcode, Send, Trash2, X } from "lucide-react";
import { Chip } from "@/components/hud";
import { Button, LinkButton, Select } from "@/components/ui";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { BlingTagInput } from "@/components/BlingTagInput";
import { BulkEnrichButton } from "@/components/BulkEnrichButton";
import { RelookupButton } from "@/components/RelookupButton";
import { TextEditModalLoader } from "@/components/products/TextEditModalLoader";
import { ProductsViewSkeleton } from "@/components/products/ProductsViewSkeleton";
import { useProductSelection } from "@/components/products/useProductSelection";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import type { ErpSendChoice } from "@/components/products/useErpApiExport";
import { useBlingExport } from "@/components/products/useBlingExport";
import { useOlistExport } from "@/components/products/useOlistExport";
import { OPERATOR_FILTERS, imageCategory, matchesFilter, statusHumano } from "@/lib/product-status-humano";
import { CATEGORY_REFERENCE_PHOTOS_ENABLED } from "@/lib/feature-flags";
import type { QueueProduct } from "@/lib/product-queue";
import { fromJsonString } from "@/lib/json";
import { imageThumb } from "@/lib/image-thumb";
import { ProductThumbnail } from "@/components/ProductThumbnail";
import { saveFilteredQueue } from "@/lib/filtered-queue";
import { requiredSlotsOf } from "@/lib/image-sets";
import { scorePercent } from "@/components/Badges";

// Filtro por estado das imagens (só admin). Mesmas 6 opções do grid antigo.
const IMG_FILTERS = ["all", "gerada", "review", "approved", "none", "own"] as const;

function relationBucket(relationType: string | null | undefined) {
  return relationType === "parent" || relationType === "variation" ? relationType : "simple";
}

function imageMatches(product: QueueProduct, filter: string, requiredPhotoCount: number) {
  if (filter === "all") return true;
  const c = imageCategory({ ...product, requiredPhotoCount });
  if (filter === "gerada") return c === "review" || c === "approved" || c === "generating";
  if (filter === "review") return c === "review";
  if (filter === "approved") return c === "approved";
  if (filter === "none") return c === "none";
  if (filter === "own") return c === "own";
  return true;
}

// Cor da borda de cada slot no mini preview, pelo mesmo status usado no painel
// completo do produto (ProductImagesPanel).
const SLOT_TONE_VAR: Record<string, string> = {
  approved: "var(--ok)",
  pending_review: "var(--warn)",
  generating: "var(--info)",
  rejected: "var(--danger)",
};

type SlotImage = { slot: string; status: string; publicUrl: string | null };

// A foto de fundo branco pra moldura principal: so conta se ja tem imagem de
// verdade (nao "gerando") e nao foi rejeitada.
function fundoBrancoUrl(images: SlotImage[], imageSet?: string): string {
  const img = images.find((i) => i.slot === requiredSlotsOf(imageSet)[0]);
  if (!img?.publicUrl) return "";
  if (img.status !== "pending_review" && img.status !== "approved") return "";
  return img.publicUrl;
}

// Ordem por status (só admin). Copiada de DashboardProductGrid.tsx:774-781.
function statusOrderRank(status: string) {
  if (["confirmed", "manual_source", "visual_reference", "partial_reference"].includes(status)) return 1;
  if (["ai_pending", "ai_generated", "ai_approved", "ready_to_export", "exported", "ai_rejected"].includes(status)) return 2;
  if (["ignored_ml", "variation_no_ml"].includes(status)) return 3;
  if (["pending_review", "reviewing"].includes(status)) return 4;
  if (status === "prohibited") return 5;
  return 4;
}

// Tooltip do aviso de confianca. Copiada de DashboardProductGrid.tsx:784-807.
function confidenceReason(product: QueueProduct) {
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
    marca_conflitante: "marca da planilha diferente da marca do anúncio",
    gtin_conflitante: "GTIN da planilha diferente do GTIN do anúncio",
    nome_com_baixa_similaridade: "título do anúncio pouco parecido com o nome da planilha"
  };
  return labels[code] ?? code;
}

// Estado do dialogo "Enviar pro ERP": conta os 3 grupos e guarda o resolve da
// escolha (so completos / todos / cancelar).
type SendDialogState = {
  open: boolean;
  completos: number;
  incompletos: number;
  variacoes: number;
  bloqueados: number;
  resolve: ((v: ErpSendChoice) => void) | null;
};
const CLOSED_SEND: SendDialogState = { open: false, completos: 0, incompletos: 0, variacoes: 0, bloqueados: 0, resolve: null };

// Texto do dialogo: separa o que vai, o que vai marcado "REVISAR" e as variacoes
// (que NAO sao ignoradas — viajam dentro do payload do pai).
function sendDescription(s: SendDialogState, erp: string) {
  const linhas = [
    `Enviar ${s.completos} produto(s) pro ${erp}? Cria os novos e ATUALIZA os existentes (mesmo SKU), com as imagens aprovadas.`
  ];
  if (s.variacoes) {
    linhas.push(`${s.variacoes} variação(ões) selecionada(s) vão junto com o produto pai — não contam como envio separado.`);
  }
  if (s.incompletos) {
    linhas.push(
      `${s.incompletos} selecionado(s) ainda não têm descrição gerada. "Somente os completos" deixa esses de fora; "Publicar mesmo assim" envia todos, e os incompletos chegam no ${erp} com REVISAR no nome.`
    );
  }
  if (s.bloqueados) {
    linhas.push(`${s.bloqueados} produto(s) proibido(s) ficam de fora nos dois casos.`);
  }
  return linhas.join("\n\n");
}

type ProductsWorklistProps = {
  clientRequests?: Record<string, string[]>;
  products: QueueProduct[];
  isAdmin: boolean;
  isCliente: boolean;
  initialFilter: string;
  initialImgFilter: string;
  initialCategoryFilter: string;
  projectId: string;
  requiredPhotoCount: number;
  baseOnly: boolean;
  blingTag: string;
  projectErp: "bling" | "olist";
  categories: { id: string; name: string }[];
};

// A fila completa vem no RSC. Evita gerar tambem o HTML de centenas de linhas
// no servidor; o navegador monta a tabela apos hidratar o skeleton inicial.
export function ProductsWorklist(props: ProductsWorklistProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? <ProductsWorklistContent {...props} /> : <ProductsViewSkeleton view="list" />;
}

function ProductsWorklistContent({
  products, clientRequests,
  isAdmin,
  isCliente,
  initialFilter,
  initialImgFilter,
  initialCategoryFilter,
  projectId,
  requiredPhotoCount,
  baseOnly,
  blingTag,
  projectErp,
  categories
}: ProductsWorklistProps) {
  // Categoria/fotos de referencia (slots 5/6) e coisa de usuario interno: o
  // cliente nao tem essa funcionalidade (decisao do dono, 2026-08-25).
  const mostraCategoria = !isCliente && CATEGORY_REFERENCE_PHOTOS_ENABLED;
  const router = useRouter();
  const [filter, setFilter] = useState(initialFilter || "todos");
  const [imgFilter, setImgFilter] = useState<string>(
    (IMG_FILTERS as readonly string[]).includes(initialImgFilter) ? initialImgFilter : "all"
  );
  // Mantem sincronizado se o ?img= mudar (ex.: clicar "Revisar fotos" ja estando
  // em /products) — mesmo padrao do grid velho (DashboardProductGrid.tsx:257-266).
  const searchParams = useSearchParams();
  const imgParam = searchParams.get("img");
  useEffect(() => {
    if (imgParam && (IMG_FILTERS as readonly string[]).includes(imgParam)) setImgFilter(imgParam);
  }, [imgParam]);
  // Tipo de produto (relationType). Legado nao normalizado (null ou lixo da
  // planilha antiga) cai em "simples", igual ao resto do codigo, que so trata
  // "variation"/"parent" como especiais.
  const [typeFilter, setTypeFilter] = useState<"all" | "simple" | "grade" | "parent" | "variation">("all");
  const [statusSort, setStatusSort] = useState<"none" | "asc" | "desc">("none");
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [cloneOverrides, setCloneOverrides] = useState<Record<string, boolean>>({});
  const [shareDescOverrides, setShareDescOverrides] = useState<Record<string, boolean>>({});
  const [activeModalId, setActiveModalId] = useState<string | null>(null);

  const selection = useProductSelection(`automatruth:selecao:produtos:${projectId}`);
  const range = useShiftClickRange<string>();
  const bling = useBlingExport(products.map((p) => ({
    id: p.id,
    originalName: p.originalName,
    status: p.status,
    relationType: p.relationType,
    sku: p.sku,
    parentSku: p.parentSku
  })));
  const olist = useOlistExport(products.map((p) => ({
    id: p.id,
    originalName: p.originalName,
    status: p.status,
    relationType: p.relationType,
    sku: p.sku,
    parentSku: p.parentSku
  })));

  // Confirmacoes via ConfirmDialog (o hook delega a decisao ao caller).
  const [deleteState, setDeleteState] = useState<{ open: boolean; count: number; run: (() => void) | null }>({ open: false, count: 0, run: null });
  const [sendState, setSendState] = useState<SendDialogState>(CLOSED_SEND);
  const [notConnectedOpen, setNotConnectedOpen] = useState(false);
  const [sendOlistState, setSendOlistState] = useState<SendDialogState>(CLOSED_SEND);
  const [olistNotConnectedOpen, setOlistNotConnectedOpen] = useState(false);
  const [bulkGtinConfirmOpen, setBulkGtinConfirmOpen] = useState(false);
  const [bulkGtinRunning, setBulkGtinRunning] = useState(false);
  const [bulkGtinResult, setBulkGtinResult] = useState<{ assigned: number; total: number; poolExhausted: boolean } | null>(null);
  const [bulkGtinError, setBulkGtinError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>(initialCategoryFilter || "all");
  const [changingCategory, setChangingCategory] = useState(false);
  const [categoryChoice, setCategoryChoice] = useState<string>("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  // So conta produto simples/variacao - produto pai fica de fora do
  // preenchimento em massa (mesmo criterio da rota assign-bulk).
  const missingGtinCount = products.filter((p) => !p.gtin && p.relationType !== "parent").length;

  async function runBulkGtinAssign() {
    setBulkGtinConfirmOpen(false);
    setBulkGtinRunning(true);
    setBulkGtinError(null);
    setBulkGtinResult(null);
    try {
      const response = await fetch("/api/products/barcode/assign-bulk", { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao atribuir códigos em massa.");
      setBulkGtinResult({ assigned: data.assigned, total: data.total, poolExhausted: data.poolExhausted });
      router.refresh();
    } catch (err) {
      setBulkGtinError(err instanceof Error ? err.message : "Falha ao atribuir códigos em massa.");
    } finally {
      setBulkGtinRunning(false);
    }
  }

  // Produto com status efetivo (override do modal) para o statusHumano refletir mudancas.
  function withEffectiveStatus(p: QueueProduct): QueueProduct & { requiredPhotoCount: number; baseOnly: boolean } {
    const override = statusOverrides[p.id];
    const exportedNow = bling.exportedNow.has(p.id);
    const olistExportedNow = olist.exportedNow.has(p.id);
    return {
      ...p,
      requiredPhotoCount,
      baseOnly,
      status: override ?? p.status,
      blingExportedAt: exportedNow ? (p.blingExportedAt ?? new Date()) : p.blingExportedAt,
      olistExportedAt: olistExportedNow ? (p.olistExportedAt ?? new Date()) : p.olistExportedAt
    };
  }

  const visible = useMemo(() => {
    const filtered = products.filter((p) => {
      const eff = withEffectiveStatus(p);
      if (filter === "ajustes-cliente" ? !clientRequests?.[p.id] : !matchesFilter(eff, filter)) return false;
      if (imgFilter !== "all" && !imageMatches(p, imgFilter, requiredPhotoCount)) return false;
      const bucket = relationBucket(p.relationType);
      // "grade" = pai + variacoes juntos, sem os simples.
      if (typeFilter === "grade" ? bucket === "simple" : typeFilter !== "all" && bucket !== typeFilter) return false;
      if (categoryFilter === "none" && p.category) return false;
      if (categoryFilter !== "all" && categoryFilter !== "none" && p.category?.id !== categoryFilter) return false;
      return true;
    });
    if (statusSort === "none") return filtered;
    return [...filtered].sort((a, b) => {
      const ra = statusOrderRank(statusOverrides[a.id] ?? a.status);
      const rb = statusOrderRank(statusOverrides[b.id] ?? b.status);
      return statusSort === "asc" ? ra - rb : rb - ra;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, clientRequests, filter, imgFilter, typeFilter, categoryFilter, statusSort, statusOverrides, bling.exportedNow, olist.exportedNow]);

  const selectedIds = selection.selectedIds;
  const todosVisiveisSelecionados = visible.length > 0 && visible.every((p) => selectedIds.has(p.id));

  // Guarda o que esta na tela como FILA de revisao, na ordem exibida. A pagina do
  // produto usa isso pro Anterior/Proximo, entao filtrar "Falta revisar" e entrar
  // num produto passa a navegar SO entre os filtrados (ver lib/filtered-queue.ts).
  useEffect(() => {
    saveFilteredQueue(projectId, visible.map((p) => p.id));
  }, [projectId, visible]);

  // Falha de toggle nunca e silenciosa: reverte E avisa o porque.
  const [toggleMsg, setToggleMsg] = useState("");

  async function toggleClone(productId: string, next: boolean) {
    setCloneOverrides((prev) => ({ ...prev, [productId]: next }));
    setToggleMsg("");
    try {
      const res = await fetch(`/api/products/${productId}/clone-parent`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cloneParentData: next })
      });
      if (!res.ok) {
        setCloneOverrides((prev) => ({ ...prev, [productId]: !next })); // reverte se falhar
        setToggleMsg(`Não deu para salvar "Clonar dados do pai" (erro ${res.status}). O valor voltou ao que era.`);
        return;
      }
      // Re-renderiza a lista: clonar=Sim esconde as variacoes; Nao mostra de novo.
      router.refresh();
    } catch {
      setCloneOverrides((prev) => ({ ...prev, [productId]: !next }));
      setToggleMsg('Sem conexão ao salvar "Clonar dados do pai". O valor voltou ao que era.');
    }
  }

  async function toggleShareDescription(productId: string, next: boolean) {
    setShareDescOverrides((prev) => ({ ...prev, [productId]: next }));
    setToggleMsg("");
    try {
      const res = await fetch(`/api/products/${productId}/share-parent-description`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ shareParentDescription: next })
      });
      if (!res.ok) {
        setShareDescOverrides((prev) => ({ ...prev, [productId]: !next })); // reverte se falhar
        setToggleMsg(`Não deu para salvar "Usar descrição do pai" (erro ${res.status}). O valor voltou ao que era.`);
        return;
      }
      router.refresh();
    } catch {
      setShareDescOverrides((prev) => ({ ...prev, [productId]: !next }));
      setToggleMsg('Sem conexão ao salvar "Usar descrição do pai". O valor voltou ao que era.');
    }
  }

  async function applyCategoryToSelection() {
    setCategoryBusy(true);
    setCategoryError(null);
    try {
      let categoryId: string | null = categoryChoice === "__none__" ? null : categoryChoice;
      if (categoryChoice === "__new__") {
        const name = newCategoryName.trim();
        if (!name) throw new Error("Digite o nome da categoria nova.");
        const createRes = await fetch(`/api/projects/${projectId}/categories`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name })
        });
        const createData = await createRes.json().catch(() => ({}));
        if (!createRes.ok || !createData.ok) throw new Error(createData.error || "Falha ao criar categoria.");
        categoryId = createData.category.id;
      }
      const res = await fetch("/api/products/category/assign-bulk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productIds: [...selectedIds], categoryId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao mudar categoria.");
      setChangingCategory(false);
      setCategoryChoice("");
      setNewCategoryName("");
      router.refresh();
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : "Falha ao mudar categoria.");
    } finally {
      setCategoryBusy(false);
    }
  }

  function onDelete() {
    void selection.deleteSelected({
      onConfirmNeeded: (count, run) => setDeleteState({ open: true, count, run })
    });
  }

  function onSend() {
    void bling.sendToBling([...selectedIds], {
      confirm: ({ completos, incompletos, variacoes, bloqueados }) =>
        new Promise<ErpSendChoice>((resolve) => setSendState({ open: true, completos, incompletos, variacoes, bloqueados, resolve })),
      onNotConnected: () => setNotConnectedOpen(true)
    });
  }

  function onSendOlist() {
    void olist.sendToOlist([...selectedIds], {
      confirm: ({ completos, incompletos, variacoes, bloqueados }) =>
        new Promise<ErpSendChoice>((resolve) => setSendOlistState({ open: true, completos, incompletos, variacoes, bloqueados, resolve })),
      onNotConnected: () => setOlistNotConnectedOpen(true)
    });
  }

  const modalProduct = activeModalId ? products.find((p) => p.id === activeModalId) ?? null : null;

  return (
    <div className="flex flex-col-reverse gap-4 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 overflow-hidden rounded-card border shadow-soft lg:order-2" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
      {/* Erro de toggle (clonar/descricao do pai): reverteu e explica o porque. */}
      {toggleMsg && (
        <p
          role="status"
          aria-live="polite"
          className="border-b px-4 py-2 text-xs font-semibold"
          style={{ borderColor: "var(--danger)", background: "color-mix(in srgb, var(--danger) 12%, transparent)", color: "var(--danger)" }}
        >
          {toggleMsg}
        </p>
      )}
      {/* Resultado da atribuicao de GTIN em massa */}
      {bulkGtinResult && (
        <p
          role="status"
          aria-live="polite"
          className="border-b px-4 py-2 text-xs font-semibold"
          style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--ok) 12%, transparent)", color: "var(--ok)" }}
        >
          {bulkGtinResult.assigned} de {bulkGtinResult.total} produto(s) receberam código de barra.
          {bulkGtinResult.poolExhausted ? " O pool esgotou antes de terminar — avise o admin pra importar mais códigos." : ""}
        </p>
      )}
      {bulkGtinError && (
        <p
          role="status"
          aria-live="polite"
          className="border-b px-4 py-2 text-xs font-semibold"
          style={{ borderColor: "var(--danger)", background: "color-mix(in srgb, var(--danger) 12%, transparent)", color: "var(--danger)" }}
        >
          {bulkGtinError}
        </p>
      )}
      {/* Faixa de feedback (bulkMsg) — copiada de DashboardProductGrid.tsx:437-453 */}
      {projectErp === "bling" && bling.bulkMsg && (
        <p
          role="status"
          aria-live="polite"
          className="border-b px-4 py-2 text-xs font-semibold"
          style={{
            borderColor: bling.bulkMsgType === "ok" ? "var(--ok)" : bling.bulkMsgType === "err" ? "var(--danger)" : "var(--line)",
            background:
              bling.bulkMsgType === "ok"
                ? "color-mix(in srgb, var(--ok) 12%, transparent)"
                : bling.bulkMsgType === "err"
                  ? "color-mix(in srgb, var(--danger) 12%, transparent)"
                  : "var(--panel)",
            color: bling.bulkMsgType === "ok" ? "var(--ok)" : bling.bulkMsgType === "err" ? "var(--danger)" : "var(--ink)"
          }}
        >
          {bling.bulkMsg}
        </p>
      )}
      {/* Progresso + log ao vivo — copiado de DashboardProductGrid.tsx:454-481 */}
      {projectErp === "bling" && bling.exportProgress && (
        <div className="border-b px-4 py-2" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
          <div role="status" aria-live="polite" className="flex items-center justify-between text-xs font-semibold" style={{ color: "var(--ink)" }}>
            <span>{bling.exporting ? "Enviando pro Bling..." : "Envio concluído"}</span>
            <span>{bling.exportProgress.done}/{bling.exportProgress.total}</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div className="h-full transition-all" style={{ width: `${bling.exportProgress.total ? (bling.exportProgress.done / bling.exportProgress.total) * 100 : 0}%`, background: "var(--neon)" }} />
          </div>
          {!bling.exporting && <ResumoEnvio log={bling.exportLog} />}
          {bling.exportLog.length > 0 && (
            <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-xs">
              {bling.exportLog.map((r, i) => (
                <li key={i} style={{ color: r.ok ? "var(--ok)" : "var(--danger)" }}>
                  {r.ok ? <Check size={12} className="inline" aria-hidden /> : <X size={12} className="inline" aria-hidden />} <span className="font-medium">{r.name}</span>
                  {r.ok ? (
                    <span style={{ color: "var(--muted)" }}> — {r.action === "created" ? "criado" : r.action === "updated" ? "atualizado" : "pulado"}</span>
                  ) : (
                    <span className="break-words"> — {r.error}</span>
                  )}
                          {r.warn && <span className="break-words" style={{ color: "var(--warn)" }}> <AlertTriangle size={12} className="inline" aria-hidden /> {r.warn}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {/* Faixa de feedback do Olist (segunda faixa, mesmo padrao da do Bling) */}
      {projectErp === "olist" && olist.bulkMsg && (
        <p
          role="status"
          aria-live="polite"
          className="border-b px-4 py-2 text-xs font-semibold"
          style={{
            borderColor: olist.bulkMsgType === "ok" ? "var(--ok)" : olist.bulkMsgType === "err" ? "var(--danger)" : "var(--line)",
            background:
              olist.bulkMsgType === "ok"
                ? "color-mix(in srgb, var(--ok) 12%, transparent)"
                : olist.bulkMsgType === "err"
                  ? "color-mix(in srgb, var(--danger) 12%, transparent)"
                  : "var(--panel)",
            color: olist.bulkMsgType === "ok" ? "var(--ok)" : olist.bulkMsgType === "err" ? "var(--danger)" : "var(--ink)"
          }}
        >
          {olist.bulkMsg}
        </p>
      )}
      {/* Progresso + log ao vivo do Olist (mesmo markup da faixa do Bling) */}
      {projectErp === "olist" && olist.exportProgress && (
        <div className="border-b px-4 py-2" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
          <div role="status" aria-live="polite" className="flex items-center justify-between text-xs font-semibold" style={{ color: "var(--ink)" }}>
            <span>{olist.exporting ? "Enviando pro Olist..." : "Envio concluído"}</span>
            <span>{olist.exportProgress.done}/{olist.exportProgress.total}</span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div className="h-full transition-all" style={{ width: `${olist.exportProgress.total ? (olist.exportProgress.done / olist.exportProgress.total) * 100 : 0}%`, background: "var(--neon)" }} />
          </div>
          {!olist.exporting && <ResumoEnvio log={olist.exportLog} />}
          {olist.exportLog.length > 0 && (
            <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-xs">
              {olist.exportLog.map((r, i) => (
                <li key={i} style={{ color: r.ok ? "var(--ok)" : "var(--danger)" }}>
                  {r.ok ? <Check size={12} className="inline" aria-hidden /> : <X size={12} className="inline" aria-hidden />} <span className="font-medium">{r.name}</span>
                  {r.ok ? (
                    <span style={{ color: "var(--muted)" }}> — {r.action === "created" ? "criado" : r.action === "updated" ? "atualizado" : "pulado"}</span>
                  ) : (
                    <span className="break-words"> — {r.error}</span>
                  )}
                          {r.warn && <span className="break-words" style={{ color: "var(--warn)" }}> <AlertTriangle size={12} className="inline" aria-hidden /> {r.warn}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Tabela: checkbox + Produto + Status + Acao */}
      <div className="overflow-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }}>
            <tr>
              <th className="w-10 px-3 py-3">
                <input
                  type="checkbox"
                  aria-label="Selecionar todos"
                  checked={todosVisiveisSelecionados}
                  ref={(el) => {
                    if (el) el.indeterminate = selectedIds.size > 0 && !todosVisiveisSelecionados;
                  }}
                  onChange={(e) => selection.setAll(visible.map((p) => p.id), e.target.checked)}
                />
              </th>
              <th className="px-4 py-3">Produto</th>
              <th className="px-4 py-3">Status</th>
              {mostraCategoria && <th className="px-4 py-3">Categoria</th>}
              <th className="px-4 py-3 text-right">Ação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--line)]">
            {visible.map((product) => {
              const eff = withEffectiveStatus(product);
              const s = statusHumano(eff);
              const ownPhotos = fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim());
              const myPhoto = product.manualPhotoUrl?.trim() ? product.manualPhotoUrl : ownPhotos[0] || "";
              const aiPhoto = fundoBrancoUrl(product.images, product.imageSet);
              const framePhoto = aiPhoto || myPhoto;
              // undefined = URL legada que nao e foto (pagina do ML, link
              // assinado expirado, proxy aninhado). Cai no estado "sem foto" em
              // vez de renderizar <img> sem src.
              const frameThumb = imageThumb(framePhoto, 96);
              const hasAi = product.hasAi;
              const showLowConfidence = product.confidenceLevel === "baixa" && s.group === "revisar";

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
                      onClick={range.onCheckboxClick}
                      onChange={(e) => selection.setMany(range.resolveRangeIds(product.id, visible.map((p) => p.id)), e.target.checked)}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-start gap-2.5">
                      <Link href={`/products/${product.id}`} prefetch={false} className="flex shrink-0 items-start gap-1.5" title="Ver fotos do produto">
                        {frameThumb ? (
                          <ProductThumbnail src={frameThumb} alt="" title={aiPhoto ? "Foto de fundo branco gerada" : "Sua foto do produto"} className="h-11 w-11 shrink-0 rounded-control border object-cover" style={{ borderColor: "var(--line)" }} />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-dashed" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                            <ImageOff size={15} />
                          </div>
                        )}
                        {!product.useOwnImages && (
                          <div className="grid grid-cols-2 gap-0.5" title="Fotos do anúncio (clique para revisar)">
                            {requiredSlotsOf(product.imageSet).map((slot) => {
                              const img = product.images.find((i) => i.slot === slot);
                              const tone = img ? SLOT_TONE_VAR[img.status] : undefined;
                              return img?.publicUrl ? (
                                <ProductThumbnail key={slot} src={imageThumb(img.publicUrl, 48)} alt="" className="h-5 w-5 rounded-sm border object-cover" style={{ borderColor: tone || "var(--line)" }} />
                              ) : (
                                <div key={slot} className="h-5 w-5 rounded-sm border border-dashed" style={{ borderColor: tone || "var(--line)" }} />
                              );
                            })}
                          </div>
                        )}
                      </Link>
                      <div className="min-w-0">
                        <Link className="font-semibold hover:underline" style={{ color: "var(--ink)" }} href={`/products/${product.id}`} prefetch={false}>
                          {product.originalName}
                        </Link>
                        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>SKU {product.sku ?? "-"}</p>
                        {clientRequests?.[product.id] && <Link className="mt-1 block text-xs font-semibold text-[var(--warn)] hover:underline"
                          href={`/products/${product.id}`} prefetch={false}>Ajuste do cliente · {clientRequests[product.id].join(" · ")}</Link>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1.5">
                      <Chip tone={s.tone}>{s.text}</Chip>
                      {showLowConfidence && (
                        <span title={confidenceReason(product)}>
                          <Chip tone="warn">Confiança baixa</Chip>
                        </span>
                      )}
                      {isAdmin && product.relationType === "parent" && (() => {
                        const clone = cloneOverrides[product.id] ?? Boolean(product.cloneParentData);
                        const shareDesc = shareDescOverrides[product.id] ?? Boolean(product.shareParentDescription);
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleClone(product.id, !clone)}
                              title="Define a coluna 'Clonar dados do pai' do export Bling para as variações deste produto"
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
                                title="Variações sem texto manual próprio usam a descrição do pai. Se houver descrição manual na variação, ela gera e exporta uma descrição combinada com a fonte do pai."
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
                    </div>
                  </td>
                  {mostraCategoria && (
                    <td className="px-4 py-3">
                      {product.category ? (
                        <Chip tone="info">{product.category.name}</Chip>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--muted)" }}>Sem categoria</span>
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {hasAi && (
                        <button
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium hover:bg-[color:var(--line)]"
                          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
                          onClick={() => setActiveModalId(product.id)}
                        >
                          <Pencil size={13} /> Texto
                        </button>
                      )}
                      <LinkButton href={`/products/${product.id}`} prefetch={false}>{s.group === "revisar" ? "Revisar" : "Ver"}</LinkButton>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {products.length === 0 ? (
        <div className="p-8 text-center">
          <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>Nenhum produto neste projeto ainda.</p>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Importe uma planilha para criar a fila de revisão.</p>
          <LinkButton className="mt-3" href="/import">Importar planilha</LinkButton>
        </div>
      ) : visible.length === 0 ? (
        <div className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto com esse filtro. Limpe o filtro para ver todos.</div>
      ) : null}

      {/* Opcoes de exportacao */}
      <div className="border-t p-4" style={{ borderColor: "var(--line)" }}>
        <CollapsibleSection title="Opções de exportação" defaultOpen={false}>
          <BlingTagInput projectId={projectId} initialTag={blingTag} />
          <p className="text-xs" style={{ color: "var(--muted)" }}>A tag vale só para a exportação por planilha (CSV).</p>
          {isAdmin && (
            <div className="space-y-4 border-t pt-4" style={{ borderColor: "var(--line)" }}>
              <BulkEnrichButton products={products.map((p) => ({ id: p.id, name: p.originalName }))} />
              <RelookupButton products={products.map((p) => ({ id: p.id, name: p.originalName }))} />
            </div>
          )}
        </CollapsibleSection>
      </div>

      {modalProduct && (
        <TextEditModalLoader
          key={modalProduct.id}
          productId={modalProduct.id}
          productName={modalProduct.originalName}
          onClose={() => setActiveModalId(null)}
          onStatusChange={(productId, status) => setStatusOverrides((prev) => ({ ...prev, [productId]: status }))}
        />
      )}

      {/* Confirmacao de atribuicao de GTIN em massa */}
      <ConfirmDialog
        open={bulkGtinConfirmOpen}
        title="Atribuir código de barra em massa"
        description={`Isso vai atribuir um código interno pra cada um dos ${missingGtinCount} produto(s) sem GTIN deste projeto, um código do pool por produto. Se o pool não tiver códigos suficientes pra todos, atribui o quanto der e avisa quantos ficaram de fora.`}
        confirmLabel="Atribuir"
        busy={bulkGtinRunning}
        onConfirm={runBulkGtinAssign}
        onCancel={() => setBulkGtinConfirmOpen(false)}
      />

      {/* Confirmacao de exclusao (tone danger) */}
      <ConfirmDialog
        open={deleteState.open}
        tone="danger"
        title="Excluir produtos"
        description={`Excluir ${deleteState.count} produto(s)? Candidatos, textos e imagens vão junto. Não tem como desfazer.`}
        confirmLabel="Excluir"
        busy={selection.deleting}
        onConfirm={() => { deleteState.run?.(); setDeleteState({ open: false, count: 0, run: null }); }}
        onCancel={() => setDeleteState({ open: false, count: 0, run: null })}
      />

      {/* Confirmacao de envio pro Bling */}
      {projectErp === "bling" && (
        <ConfirmDialog
          open={sendState.open}
          title="Enviar pro Bling"
          description={<span style={{ whiteSpace: "pre-line" }}>{sendDescription(sendState, "Bling")}</span>}
          confirmLabel={sendState.incompletos ? "Somente os completos" : "Enviar"}
          secondaryLabel={sendState.incompletos ? `Publicar mesmo assim (${sendState.completos + sendState.incompletos})` : undefined}
          onSecondary={() => { sendState.resolve?.("todos"); setSendState(CLOSED_SEND); }}
          onConfirm={() => { sendState.resolve?.("completos"); setSendState(CLOSED_SEND); }}
          onCancel={() => { sendState.resolve?.(false); setSendState(CLOSED_SEND); }}
        />
      )}

      {/* Bling nao conectado */}
      {projectErp === "bling" && (
        <ConfirmDialog
          open={notConnectedOpen}
          title="Conectar o Bling"
          description="Bling não está conectado. Abrir a conexão agora?"
          confirmLabel="Conectar"
          onConfirm={() => { setNotConnectedOpen(false); window.location.href = "/api/bling/oauth/start"; }}
          onCancel={() => setNotConnectedOpen(false)}
        />
      )}

      {/* Confirmacao de envio pro Olist */}
      {projectErp === "olist" && (
        <ConfirmDialog
          open={sendOlistState.open}
          title="Enviar pro Olist"
          description={<span style={{ whiteSpace: "pre-line" }}>{sendDescription(sendOlistState, "Olist")}</span>}
          confirmLabel={sendOlistState.incompletos ? "Somente os completos" : "Enviar"}
          secondaryLabel={sendOlistState.incompletos ? `Publicar mesmo assim (${sendOlistState.completos + sendOlistState.incompletos})` : undefined}
          onSecondary={() => { sendOlistState.resolve?.("todos"); setSendOlistState(CLOSED_SEND); }}
          onConfirm={() => { sendOlistState.resolve?.("completos"); setSendOlistState(CLOSED_SEND); }}
          onCancel={() => { sendOlistState.resolve?.(false); setSendOlistState(CLOSED_SEND); }}
        />
      )}

      {/* Olist nao conectado */}
      {projectErp === "olist" && (
        <ConfirmDialog
          open={olistNotConnectedOpen}
          title="Conectar o Olist"
          description="Olist não está conectado. Abrir a conexão agora?"
          confirmLabel="Conectar"
          onConfirm={() => { setOlistNotConnectedOpen(false); window.location.href = "/api/olist/oauth/start"; }}
          onCancel={() => setOlistNotConnectedOpen(false)}
        />
      )}
      </div>

      {/* Coluna de filtros (esquerda, fixa): rolar a lista nao some com o filtro. */}
      <aside
        className="w-full shrink-0 space-y-3 rounded-card border p-3 shadow-soft lg:sticky lg:top-14 lg:order-1 lg:w-52"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <p className="text-xs font-bold uppercase tracking-[.14em]" style={{ color: "var(--muted)" }}>Filtrar</p>
        <label className="block text-xs font-medium" style={{ color: "var(--muted)" }}>
          Situação
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="mt-1 h-9 w-full text-xs">
            {!isCliente && <option value="ajustes-cliente">Ajustes do cliente ({Object.keys(clientRequests ?? {}).length})</option>}
            {OPERATOR_FILTERS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Select>
        </label>
        <label className="block text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo
          <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} className="mt-1 h-9 w-full text-xs">
            <option value="all">Todos</option>
            <option value="simple">Produto simples</option>
            <option value="grade">Com variações (pai + variações)</option>
            <option value="parent">Produto principal</option>
            <option value="variation">Variação</option>
          </Select>
        </label>
        {isAdmin && (
          <>
            <label className="block text-xs font-medium" style={{ color: "var(--muted)" }}>
              Imagens
              <Select value={imgFilter} onChange={(e) => setImgFilter(e.target.value)} className="mt-1 h-9 w-full text-xs">
                <option value="all">Todas</option>
                <option value="gerada">Com IA gerada</option>
                <option value="review">IA a revisar</option>
                <option value="approved">Fotos aprovadas ({requiredPhotoCount}/{requiredPhotoCount})</option>
                <option value="none">Sem imagem</option>
                <option value="own">Minhas fotos</option>
              </Select>
            </label>
            <button
              type="button"
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 text-xs uppercase ${statusSort !== "none" ? "text-[color:var(--green-text)]" : "text-[color:var(--muted)] hover:text-[color:var(--ink)]"}`}
              title="Ordenar por status"
              onClick={() => setStatusSort((v) => (v === "none" ? "asc" : v === "asc" ? "desc" : "none"))}
            >
              Status <ArrowDownUp size={13} />
            </button>
          </>
        )}
        {mostraCategoria && (
          <label className="block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Categoria
            <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="mt-1 h-9 w-full text-xs">
              <option value="all">Todas</option>
              <option value="none">Sem categoria</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </label>
        )}
        {imgFilter === "review" && (
          <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold" style={{ borderColor: "color-mix(in srgb, var(--warn) 30%, transparent)", background: "color-mix(in srgb, var(--warn) 12%, transparent)", color: "var(--warn)" }}>
            Fotos para aprovar
            <button type="button" onClick={() => setImgFilter("all")} className="ml-0.5 hover:opacity-70" aria-label="Limpar filtro de fotos">
              <X size={12} />
            </button>
          </span>
        )}
        <p className="border-t pt-2 text-xs" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>{visible.length} produto(s)</p>
      </aside>

      {/* Coluna de acoes (direita, fixa): agir na selecao sem subir a pagina. */}
      <aside
        className="w-full shrink-0 space-y-2 rounded-card border p-3 shadow-soft lg:sticky lg:top-14 lg:order-3 lg:w-56"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <div className="flex items-center gap-2">
          <p className="text-xs font-bold uppercase tracking-[.14em]" style={{ color: "var(--muted)" }}>Ações</p>
          {selectedIds.size > 0 && (
            <button type="button" onClick={() => selection.clear()} className="ml-auto text-xs hover:underline" style={{ color: "var(--muted)" }}>limpar</button>
          )}
        </div>
        <p className="text-xs" style={{ color: selectedIds.size > 0 ? "var(--ink)" : "var(--muted)" }}>
          {selectedIds.size > 0 ? `${selectedIds.size} selecionado(s)` : "Marque produtos na lista para agir em massa."}
        </p>
        <Button
          className="w-full text-xs"
          variant="secondary"
          onClick={() => selection.setAll(visible.map((p) => p.id), !todosVisiveisSelecionados)}
          disabled={visible.length === 0}
        >
          {todosVisiveisSelecionados ? "Desmarcar todos" : `Selecionar todos (${visible.length})`}
        </Button>
        {projectErp === "bling" && (
          <>
            <Button className="w-full" variant="secondary" onClick={() => void bling.downloadSheet([...selectedIds])} disabled={!selectedIds.size || bling.downloadingSheet || bling.exporting}>
              {bling.downloadingSheet ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Baixar planilha
            </Button>
            <Button className="w-full" onClick={onSend} disabled={!selectedIds.size || bling.exporting || bling.downloadingSheet}>
              {bling.exporting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Enviar pro Bling
            </Button>
          </>
        )}
        {projectErp === "olist" && (
          <>
            <Button className="w-full" variant="secondary" onClick={() => void olist.downloadSheet([...selectedIds])} disabled={!selectedIds.size || olist.downloadingSheet || olist.exporting}>
              {olist.downloadingSheet ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Baixar planilha
            </Button>
            <Button className="w-full" onClick={onSendOlist} disabled={!selectedIds.size || olist.exporting || olist.downloadingSheet}>
              {olist.exporting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Enviar pro Olist
            </Button>
          </>
        )}
        {mostraCategoria && (
          <Button className="w-full" variant="secondary" onClick={() => setChangingCategory((v) => !v)} disabled={!selectedIds.size}>
            <Pencil size={14} /> Mudar categoria
          </Button>
        )}
        <Button className="w-full" variant="danger" onClick={onDelete} disabled={!selectedIds.size || selection.deleting}>
          {selection.deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Excluir{selectedIds.size ? ` (${selectedIds.size})` : ""}
        </Button>
        {changingCategory && mostraCategoria && (
          <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
            <div className="space-y-2">
              <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
                Categoria
                <Select value={categoryChoice} onChange={(e) => setCategoryChoice(e.target.value)} className="mt-1 h-9 w-full">
                  <option value="" disabled>Escolha uma categoria...</option>
                  <option value="__none__">Sem categoria</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                  <option value="__new__">+ Criar nova categoria...</option>
                </Select>
              </label>
              {categoryChoice === "__new__" && (
                <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
                  Nome da categoria nova
                  <input
                    className="mt-1 h-9 w-full rounded-control border px-2 text-sm"
                    style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--ink)" }}
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                  />
                </label>
              )}
              <Button className="w-full" onClick={applyCategoryToSelection} disabled={categoryBusy || categoryChoice === ""}>
                {categoryBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Aplicar a {selectedIds.size} produto(s)
              </Button>
              <button type="button" onClick={() => { setChangingCategory(false); setCategoryError(null); }} className="text-xs hover:underline" style={{ color: "var(--muted)" }}>
                cancelar
              </button>
            </div>
            {categoryError && <p className="mt-2 text-xs font-semibold" style={{ color: "var(--danger)" }}>{categoryError}</p>}
          </div>
        )}
        {!isCliente && missingGtinCount > 0 && (
          <Button
            variant="secondary"
            className="w-full text-xs"
            onClick={() => setBulkGtinConfirmOpen(true)}
            disabled={bulkGtinRunning}
          >
            {bulkGtinRunning ? <Loader2 size={14} className="animate-spin" /> : <ScanBarcode size={14} />}
            Atribuir código ({missingGtinCount})
          </Button>
        )}
      </aside>
    </div>
  );
}

// Momento "terminei": resumo inescapavel do envio, em vez de contar o log na mao.
function ResumoEnvio({ log }: { log: Array<{ ok: boolean; action?: string }> }) {
  if (!log.length) return null;
  const criados = log.filter((r) => r.ok && r.action === "created").length;
  const atualizados = log.filter((r) => r.ok && r.action === "updated").length;
  const pulados = log.filter((r) => r.ok && r.action !== "created" && r.action !== "updated").length;
  const falhas = log.filter((r) => !r.ok).length;
  return (
    <p role="status" aria-live="polite" className="mt-2 text-sm font-semibold" style={{ color: falhas ? "var(--danger)" : "var(--ok)" }}>
      {falhas ? <AlertTriangle size={14} className="inline" aria-hidden /> : <Check size={14} className="inline" aria-hidden />}{" "}
      {criados} criado{criados === 1 ? "" : "s"} · {atualizados} atualizado{atualizados === 1 ? "" : "s"}
      {pulados ? ` · ${pulados} pulado${pulados === 1 ? "" : "s"}` : ""}
      {falhas ? ` · ${falhas} falha${falhas === 1 ? "" : "s"} — veja o log abaixo` : " · tudo certo"}
    </p>
  );
}
