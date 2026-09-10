"use client";

import { ChevronDown, ChevronRight, Download, ImageOff, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "@/components/ui";
import { MlSimulateProductModal } from "@/components/MlSimulateProductModal";
import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import {
  PricingCompetitorSetPanel,
  type PricingCompetitorSetData
} from "@/components/PricingCompetitorSetPanel";
import type { PricingCompetitorProductSummary } from "@/components/PricingCompetitorSetQueue";
import {
  MarketplaceApproval,
  ProductSimulator,
  listingTypePresentation,
  type MlApprovalCandidate
} from "@/components/PricingDecisionTable";
import { MlCategoryConfirmation } from "@/components/pricing/MlCategoryConfirmation";
import { MlCouponCalculator } from "@/components/MlCouponCalculator";
import { MlMarketPosition } from "@/components/pricing/MlMarketPosition";
import { PricingCardGrid, PricingCardShell } from "@/components/pricing/PricingCardShell";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { fromJsonString } from "@/lib/json";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { toPricingDecision } from "@/lib/pricing-decision-view";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
import { money } from "@/lib/utils";
import {
  buildPricingCardItems,
  parseBrazilianCost,
  resolveManualPricesPayload,
  type AguardandoCardProduct
} from "@/lib/pricing-cards";
import {
  approvalsFromResults,
  approvalSituation,
  filterWorkspaceResults,
  formatPercentValue,
  hasWorkspaceAlert,
  marginPercentValue,
  profitColor,
  recommendedApprovalCandidate,
  sameApprovalCandidate,
  type PricingWorkspaceFilter,
  type PricingWorkspaceResult
} from "@/components/pricing/PricingWorkspace";

export type MlPricingPanelDefaults = {
  marginPercent?: number | null;
  taxPercent?: number | null;
  extraPercent?: number | null;
  extraFixedFee?: number | null;
  reputation?: string | null;
  buyerFreeShipping?: boolean | null;
  listingTypeId?: string | null;
};

type MlCardFilter = "aguardando" | PricingWorkspaceFilter;

const FILTERS: Array<{ value: MlCardFilter; label: string }> = [
  { value: "aguardando", label: "Aguardando" },
  { value: "all", label: "Todos" },
  { value: "pending", label: "Pendentes" },
  { value: "alerts", label: "Alertas" },
  { value: "approved", label: "Aprovados" }
];

function formatDefault(value: number | null | undefined, fallback: string) {
  return value != null && Number.isFinite(value) ? String(value) : fallback;
}

type ApprovalAction = "approve" | "revoke";

export function MlPricingPanel({
  projectId,
  defaults,
  manualPricingProducts,
  decidedResults,
  competitorProducts,
  configuredStoreId,
  focusedProductId = null
}: {
  projectId: string;
  defaults?: MlPricingPanelDefaults;
  manualPricingProducts: AguardandoCardProduct[];
  decidedResults: PricingWorkspaceResult[];
  competitorProducts: PricingCompetitorProductSummary[];
  configuredStoreId?: string | null;
  focusedProductId?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"margin" | "manual">(() => focusedProductId ? "manual" : "margin");
  const [marginPercent, setMarginPercent] = useState(() => formatDefault(defaults?.marginPercent, "20"));
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState(() => formatDefault(defaults?.taxPercent, "0"));
  const [extraPercent, setExtraPercent] = useState(() => formatDefault(defaults?.extraPercent, "0"));
  const [extraFixedFee, setExtraFixedFee] = useState(() => formatDefault(defaults?.extraFixedFee, "0"));
  const [reputation, setReputation] = useState(defaults?.reputation || "verde");
  const [shippingType, setShippingType] = useState(defaults?.buyerFreeShipping ? "gratis" : "pago");
  const [listingTypeId, setListingTypeId] = useState(defaults?.listingTypeId === "gold_special" ? "gold_special" : "gold_pro");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<MlCardFilter>("aguardando");
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [costErrors, setCostErrors] = useState<Record<string, string>>({});
  const [workspaceResults, setWorkspaceResults] = useState<PricingWorkspaceResult[]>(decidedResults);
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(() => approvalsFromResults(decidedResults));
  const selectionStorageKey = `automatruth:selecao:precificacao-ml:${projectId}`;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(loadSelectionIds(selectionStorageKey)));
  const range = useShiftClickRange<string>();
  const [simulationApprovals, setSimulationApprovals] = useState<Record<string, MlApprovalCandidate>>({});
  const [competitorSets, setCompetitorSets] = useState<Record<string, PricingCompetitorSetData>>(
    () => Object.fromEntries(competitorProducts.map((product) => [product.productId, product.competitorSet]))
  );
  const [approvalActions, setApprovalActions] = useState<Record<string, ApprovalAction>>({});
  const [approvalErrors, setApprovalErrors] = useState<Record<string, string>>({});
  const [competitorsOpenId, setCompetitorsOpenId] = useState<string | null>(null);
  const contextRef = useRef(projectId);
  contextRef.current = projectId;
  const approvalOperationsRef = useRef(new Map<string, { token: number; controller: AbortController }>());
  const approvalTokenRef = useRef(0);
  const lastResetContextRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedIds]);
  }, [selectionStorageKey, selectedIds]);

  useEffect(() => {
    const previousContext = lastResetContextRef.current;
    lastResetContextRef.current = projectId;
    if (previousContext === null || previousContext === projectId) return;
    setWorkspaceResults(decidedResults);
    for (const operation of approvalOperationsRef.current.values()) operation.controller.abort();
    approvalOperationsRef.current.clear();
    setSelectedIds(new Set());
    setApprovalActions({});
    setApprovalErrors({});
    setSimulationApprovals({});
    setCompetitorsOpenId(null);
  }, [projectId]);

  useEffect(() => {
    for (const operation of approvalOperationsRef.current.values()) operation.controller.abort();
    approvalOperationsRef.current.clear();
    setWorkspaceResults(decidedResults);
    const nextApprovals = approvalsFromResults(decidedResults);
    setApprovals(nextApprovals);
    setApprovalActions({});
    setApprovalErrors({});
    // Poda ids obsoletos da selecao - sem isso, um id que nao corresponde
    // mais a nenhum produto/decisao atual (produto que saiu da lista,
    // rodada reprocessada etc.) fica preso no sessionStorage e pode voltar
    // sem querer num POST de geracao futuro.
    const knownIds = new Set([
      ...manualPricingProducts.map((product) => product.id),
      ...decidedResults.flatMap((result) => result.productReviewId ? [result.productReviewId] : [])
    ]);
    setSelectedIds((current) => {
      const next = new Set([...current].filter((id) => knownIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [decidedResults, manualPricingProducts]);

  useEffect(() => {
    setCompetitorSets(Object.fromEntries(competitorProducts.map((product) => [product.productId, product.competitorSet])));
  }, [competitorProducts]);

  // productId e a chave de destino do PUT (sempre productReviewId pro card
  // decidido, id do proprio produto pro aguardando); stateKey e a chave de
  // editedCosts/costErrors daquele card (result.id no decidido). `raw` vem de
  // quem chama, NUNCA relido de editedCosts[productId] aqui dentro: no card
  // decidido as duas chaves sao diferentes, e reler internamente por
  // productId dava sempre undefined e o PUT nunca saia (mesmo achado das
  // revisoes de Shopee/TikTok; no ML era latente ate o card decidido ganhar
  // custo editavel - achado Important #3 da revisao final).
  async function saveCost(productId: string, stateKey: string, raw: string | undefined) {
    if (raw === undefined) return;
    const cost = parseBrazilianCost(raw);
    if (cost == null || cost <= 0) {
      setCostErrors((current) => ({ ...current, [stateKey]: "Custo inválido." }));
      return;
    }
    try {
      const response = await fetch(`/api/products/${productId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost })
      });
      if (!response.ok) {
        setCostErrors((current) => ({ ...current, [stateKey]: "Não foi possível salvar o custo." }));
        return;
      }
      setCostErrors((current) => {
        const next = { ...current };
        delete next[stateKey];
        return next;
      });
      router.refresh();
    } catch {
      setCostErrors((current) => ({ ...current, [stateKey]: "Não foi possível salvar o custo." }));
    }
  }

  // Recebe os ids ja selecionados pra geracao: o payload nunca pode incluir
  // produto que o operador nao marcou, nem valor que ele nao viu na tela
  // (ver resolveManualPricesPayload).
  function buildManualPricesPayload(ids: string[]): Record<string, number> | null {
    const resolution = resolveManualPricesPayload({
      selectedIds: ids,
      products: manualPricingProducts,
      decidedResults: workspaceResults,
      manualPrices
    });
    if (!resolution.ok) {
      setMessage(resolution.error);
      return null;
    }
    return resolution.payload;
  }

  async function pollRun(runId: string) {
    try {
      const response = await fetch(`/api/pricing/runs?id=${runId}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) return;
      setProgress({ processed: data.processedRows, total: data.totalRows });
      if (data.status === "processing") return;
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      setMessage(`Preços gerados: ${data.okRows}. Pulados: ${data.skippedRows}. Falhas: ${data.errorRows}.`);
      setProgress(null);
      setLoading(false);
      router.refresh();
    } catch {
      /* silencioso - e um poll, tenta de novo no proximo tick */
    }
  }

  // So aguardando ou decidido-nao-aprovado entram no payload de geracao - um
  // card ja aprovado, quando marcado, serve pra selecao de envio ao Bling
  // (ver publisherSelections), nao pra regeracao. `approvals` e indexado por
  // PricingProductResult.id (result.id), mas `selectedIds` guarda
  // ProductReview.id (productReviewId) - precisa passar por
  // workspaceResults pra traduzir entre os dois espacos de chave antes de
  // comparar, senao `approvals[productReviewId]` da sempre undefined e o
  // filtro nunca exclui nada.
  function generationSelectedIds(): string[] {
    const approvedProductReviewIds = new Set(
      workspaceResults
        .filter((result) => approvals[result.id]?.status === "approved")
        .map((result) => result.productReviewId)
        .filter((id): id is string => Boolean(id))
    );
    return [...selectedIds].filter((id) => !approvedProductReviewIds.has(id));
  }

  async function generate() {
    const ids = generationSelectedIds();
    if (ids.length === 0) {
      setMessage("Selecione pelo menos um produto para gerar a precificação.");
      return;
    }
    const body: Record<string, unknown> = {
      productReviewIds: ids,
      taxPercent: inputNumber(taxPercent),
      extraPercent: inputNumber(extraPercent),
      extraFixedFee: inputNumber(extraFixedFee),
      reputation,
      buyerFreeShipping: shippingType === "gratis",
      listingTypeId
    };
    if (mode === "manual") {
      const manualPricesPayload = buildManualPricesPayload(ids);
      if (!manualPricesPayload) return;
      body.mode = "manual";
      body.manualPrices = manualPricesPayload;
    } else {
      body.marginPercent = inputNumber(marginPercent);
    }

    setLoading(true);
    setProgress(null);
    setMessage("Gerando preços com comissão e custo de envio cotados na API oficial do Mercado Livre...");
    try {
      const response = await fetch(`/api/projects/${projectId}/generate-ml-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar precos.");
      setProgress({ processed: 0, total: data.total });
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => pollRun(data.runId), 2000);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Falha ao gerar precos.");
      setLoading(false);
    }
  }

  async function runApprovalAction(
    resultId: string,
    action: ApprovalAction,
    request: (signal: AbortSignal) => Promise<void>
  ) {
    if (approvalOperationsRef.current.has(resultId)) return;
    const requestContext = contextRef.current;
    const controller = new AbortController();
    const token = ++approvalTokenRef.current;
    approvalOperationsRef.current.set(resultId, { token, controller });
    setApprovalActions((current) => ({ ...current, [resultId]: action }));
    setApprovalErrors((current) => ({ ...current, [resultId]: "" }));
    try {
      await request(controller.signal);
    } catch (error) {
      if (
        !controller.signal.aborted &&
        contextRef.current === requestContext &&
        approvalOperationsRef.current.get(resultId)?.token === token
      ) {
        setApprovalErrors((current) => ({
          ...current,
          [resultId]: error instanceof Error ? error.message : "Não foi possível atualizar a aprovação."
        }));
      }
    } finally {
      if (contextRef.current === requestContext && approvalOperationsRef.current.get(resultId)?.token === token) {
        approvalOperationsRef.current.delete(resultId);
        setApprovalActions((current) => {
          const next = { ...current };
          delete next[resultId];
          return next;
        });
      }
    }
  }

  async function approve(result: PricingWorkspaceResult) {
    const candidate = simulationApprovals[result.id] ?? recommendedApprovalCandidate(result);
    if (!candidate || candidate.status !== "ready") return;
    await runApprovalAction(result.id, "approve", async (signal) => {
      const response = await fetch("/api/pricing/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pricingProductResultId: result.id,
          approvedPriceCents: candidate.approvedPriceCents,
          pricingListingScenarioId: candidate.pricingListingScenarioId
        }),
        signal
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok || data.approval?.status !== "approved") {
        throw new Error(data?.error || "Não foi possível aprovar o preço.");
      }
      if (signal.aborted) return;
      setApprovals((current) => ({
        ...current,
        [result.id]: { id: data.approval.id, status: data.approval.status, approvedPriceCents: data.approval.approvedPriceCents }
      }));
      router.refresh();
    });
  }

  async function revoke(
    resultId: string,
    approval: MarketplaceApproval,
    productReviewId: string | null | undefined
  ) {
    await runApprovalAction(resultId, "revoke", async (signal) => {
      const response = await fetch(`/api/pricing/approvals/${approval.id}`, { method: "DELETE", signal });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Não foi possível retirar a aprovação.");
      if (signal.aborted) return;
      setApprovals((current) => {
        const next = { ...current };
        delete next[resultId];
        return next;
      });
      // O checkbox desse produto estava marcado com o sentido "selecionar
      // pra envio ao Bling" (aprovado) - ao retirar a aprovacao ele muda de
      // sentido pra "selecionar pra gerar precificacao", entao desmarca em
      // vez de deixar a selecao antiga ser reaproveitada silenciosamente
      // pra um proposito que o operador nao escolheu.
      if (productReviewId) {
        setSelectedIds((current) => {
          if (!current.has(productReviewId)) return current;
          const next = new Set(current);
          next.delete(productReviewId);
          return next;
        });
      }
      router.refresh();
    });
  }

  const cardItems = useMemo(
    () => buildPricingCardItems(manualPricingProducts, workspaceResults),
    [manualPricingProducts, workspaceResults]
  );

  const visibleItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const matchesQuery = (name: string, sku: string | null) =>
      !normalizedQuery || `${name} ${sku || ""}`.toLocaleLowerCase().includes(normalizedQuery);
    if (filter === "aguardando") {
      return cardItems.filter((item) => item.kind === "aguardando" && matchesQuery(item.product.name, item.product.sku));
    }
    if (filter === "all") {
      return cardItems.filter((item) =>
        item.kind === "aguardando"
          ? matchesQuery(item.product.name, item.product.sku)
          : matchesQuery(item.result.productName, item.result.sku)
      );
    }
    const decided = filterWorkspaceResults(workspaceResults, filter, query, approvals);
    return decided.map((result) => ({ kind: "decidido" as const, result }));
  }, [cardItems, filter, query, workspaceResults, approvals]);

  function toggleSelection(id: string, event: { checked: boolean }) {
    const visibleIds = visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id));
    const ids = range.resolveRangeIds(id, visibleIds);
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const rangeId of ids) {
        if (event.checked) next.add(rangeId);
        else next.delete(rangeId);
      }
      return next;
    });
  }

  function selectAllVisible() {
    const visibleIds = visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id));
    setSelectedIds(new Set(visibleIds));
  }

  const publisherSelections = useMemo(
    () => workspaceResults.flatMap((result): BlingPublisherSelection[] => {
      const approval = approvals[result.id];
      if (!result.productReviewId || approval?.status !== "approved" || !selectedIds.has(result.productReviewId)) return [];
      return [{ approvalId: approval.id, productReviewId: result.productReviewId }];
    }),
    [approvals, selectedIds, workspaceResults]
  );

  const competitorsOpenResult = competitorsOpenId
    ? workspaceResults.find((result) => result.id === competitorsOpenId) ?? null
    : null;

  return (
    <section className="border-y py-4" style={{ borderColor: "var(--line)" }} aria-labelledby="pricing-rules-title">
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2 id="pricing-rules-title" className="text-base font-semibold" style={{ color: "var(--ink)" }}>Regras desta rodada</h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>Aplique margem, imposto e custos oficiais do Mercado Livre.</p>
      </div>
      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button type="button" onClick={() => setMode("margin")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}>
          Por margem
        </button>
        <button type="button" onClick={() => setMode("manual")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}>
          Por valor desejado
        </button>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        {mode === "margin" && (
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Margem %
            <Input className="mt-1 h-9 w-24 tabular-nums" value={marginPercent} onChange={(e) => setMarginPercent(e.target.value)} inputMode="decimal" />
          </label>
        )}
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Imposto %
          <Input className="mt-1 h-9 w-24 tabular-nums" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Encargo extra %
          <Input className="mt-1 h-9 w-28 tabular-nums" value={extraPercent} onChange={(e) => setExtraPercent(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Encargo extra R$
          <Input className="mt-1 h-9 w-28 tabular-nums" value={extraFixedFee} onChange={(e) => setExtraFixedFee(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Reputação
          <Select className="mt-1 h-9 w-44" value={reputation} onChange={(e) => setReputation(e.target.value)}>
            <option value="verde">Verde / Sem reputacao</option>
            <option value="amarelo">Amarela</option>
            <option value="laranja_vermelho">Laranja / Vermelha</option>
          </Select>
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo de envio
          <Select className="mt-1 h-9 w-48" value={shippingType} onChange={(e) => setShippingType(e.target.value)}>
            <option value="pago">Pago pelo comprador</option>
            <option value="gratis">Frete grátis</option>
          </Select>
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo de anúncio
          <Select className="mt-1 h-9 w-36" value={listingTypeId} onChange={(e) => setListingTypeId(e.target.value)}>
            <option value="gold_special">Clássico</option>
            <option value="gold_pro">Premium</option>
          </Select>
        </label>
        <Button onClick={generate} disabled={loading || generationSelectedIds().length === 0}>
          <SlidersHorizontal size={16} /> {loading ? "Gerando..." : "Gerar precificação"}
        </Button>
        <Button variant="secondary" onClick={() => setSimulatorOpen(true)}>Simular produto</Button>
        <a className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }} href={`/api/projects/${projectId}/pricing-sheet`}>
          <Download size={16} /> Baixar planilha
        </a>
      </div>

      {progress && (
        <div className="mt-3" role="status">
          <p className="text-sm font-medium tabular-nums" style={{ color: "var(--ink)" }}>{progress.processed} de {progress.total} produtos processados</p>
          <div className="mt-1 h-2 w-full max-w-md overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div className="h-full rounded-full transition-[width]" style={{ width: `${progress.total ? Math.min(100, (progress.processed / progress.total) * 100) : 0}%`, background: "var(--neon)" }} />
          </div>
        </div>
      )}
      {message && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{message}</p>}

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Filtros">
          {FILTERS.map((item) => (
            <button key={item.value} type="button" onClick={() => setFilter(item.value)}
              className="h-8 shrink-0 rounded-md border px-3 text-sm font-medium transition-colors"
              style={{
                borderColor: filter === item.value ? "var(--ink)" : "var(--line)",
                background: filter === item.value ? "var(--ink)" : "transparent",
                color: filter === item.value ? "var(--panel)" : "var(--muted)"
              }}>
              {item.label}
            </button>
          ))}
        </div>
        <label className="relative ml-auto block w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" size={16} style={{ color: "var(--muted)" }} />
          <Input aria-label="Buscar produto ou SKU" className="h-10 w-full pl-9" value={query}
            onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto ou SKU" />
        </label>
        <Button variant="secondary" className="h-9" onClick={selectAllVisible}>Selecionar todos</Button>
        <Button variant="secondary" className="h-9" onClick={() => setSelectedIds(new Set())}>Limpar seleção</Button>
      </div>

      <PricingCardGrid>
        {visibleItems.length === 0 ? (
          <p className="px-2 py-10 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto encontrado neste filtro.</p>
        ) : visibleItems.map((item) =>
          item.kind === "aguardando" ? (
            <AguardandoMlCard
              key={item.product.id}
              product={item.product}
              focused={item.product.id === focusedProductId}
              checked={selectedIds.has(item.product.id)}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => toggleSelection(item.product.id, { checked })}
              editedCost={editedCosts[item.product.id]}
              costError={costErrors[item.product.id]}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.product.id]: value }))}
              onCommitCost={() => void saveCost(item.product.id, item.product.id, editedCosts[item.product.id])}
              showDesiredPrice={mode === "manual"}
              desiredPrice={manualPrices[item.product.id] ?? (item.product.defaultPrice != null ? String(item.product.defaultPrice) : "")}
              onDesiredPriceChange={(value) => setManualPrices((current) => ({ ...current, [item.product.id]: value }))}
            />
          ) : (
            <DecidedMlCard
              key={item.result.id}
              result={item.result}
              approval={approvals[item.result.id]}
              candidate={simulationApprovals[item.result.id] ?? recommendedApprovalCandidate(item.result)}
              action={approvalActions[item.result.id]}
              error={approvalErrors[item.result.id]}
              competitorSet={competitorSets[item.result.productReviewId ?? ""] ?? emptyCompetitorSetFor(item.result)}
              editedCost={editedCosts[item.result.id]}
              costError={costErrors[item.result.id]}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.result.id]: value }))}
              onCommitCost={() => void saveCost(
                item.result.productReviewId ?? item.result.id,
                item.result.id,
                editedCosts[item.result.id]
              )}
              checked={Boolean(item.result.productReviewId && selectedIds.has(item.result.productReviewId))}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => item.result.productReviewId && toggleSelection(item.result.productReviewId, { checked })}
              onApprove={() => void approve(item.result)}
              onRevoke={() => {
                const approval = approvals[item.result.id];
                if (approval) void revoke(item.result.id, approval, item.result.productReviewId);
              }}
              onResultUpdated={(next) => setWorkspaceResults((current) => current.map((r) => r.id === next.id ? next : r))}
              onCompetitorSetChange={(next) => setCompetitorSets((current) => ({ ...current, [next.rootProductId]: next }))}
              onApprovalCandidate={(candidate) => setSimulationApprovals((current) =>
                sameApprovalCandidate(current[item.result.id], candidate) ? current : { ...current, [item.result.id]: candidate })}
              onReviewCompetitors={() => setCompetitorsOpenId(item.result.id)}
            />
          )
        )}
      </PricingCardGrid>

      {simulatorOpen && <MlSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />}

      <BlingPricePublisher
        projectId={projectId}
        marketplace="mercado_livre"
        selections={publisherSelections}
        configuredStoreId={configuredStoreId}
        contextToken={projectId}
        onRetainSelections={(approvalIds) => {
          const productReviewIds = approvalIds
            .map((approvalId) => workspaceResults.find((r) => approvals[r.id]?.id === approvalId)?.productReviewId)
            .filter((id): id is string => Boolean(id));
          setSelectedIds(new Set(productReviewIds));
        }}
      />

      {competitorsOpenResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "var(--overlay)" }} role="dialog" aria-modal="true" aria-label={`Concorrentes de ${competitorsOpenResult.productName}`}>
          <div className="max-h-[90vh] w-full max-w-5xl overflow-auto rounded-card border" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
            <div className="sticky top-0 z-10 flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
              <h4 className="font-semibold" style={{ color: "var(--ink)" }}>Concorrentes de {competitorsOpenResult.productName}</h4>
              <button type="button" aria-label="Fechar concorrentes" className="focus-ring rounded-full p-2" onClick={() => setCompetitorsOpenId(null)}>
                <X size={18} />
              </button>
            </div>
            <PricingCompetitorSetPanel
              key={competitorsOpenResult.productReviewId ?? competitorsOpenResult.id}
              productId={competitorSets[competitorsOpenResult.productReviewId ?? ""]?.rootProductId ?? (competitorsOpenResult.productReviewId ?? competitorsOpenResult.id)}
              productName={competitorsOpenResult.productName}
              initialSet={competitorSets[competitorsOpenResult.productReviewId ?? ""] ?? emptyCompetitorSetFor(competitorsOpenResult)}
              onSetChange={(next) => setCompetitorSets((current) => ({ ...current, [next.rootProductId]: next }))}
              presentation="dialog"
            />
          </div>
        </div>
      )}
    </section>
  );
}

function AguardandoMlCard({
  product, focused = false, checked, onCheckboxClick, onToggle, editedCost, costError, onEditCost, onCommitCost,
  showDesiredPrice, desiredPrice, onDesiredPriceChange
}: {
  product: AguardandoCardProduct;
  focused?: boolean;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  editedCost: string | undefined;
  costError: string | undefined;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  showDesiredPrice: boolean;
  desiredPrice: string;
  onDesiredPriceChange: (value: string) => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  // Handoff de finalista (ex.: vindo da curadoria): rola ate o card e foca
  // o campo de valor desejado - mesmo efeito que existia no ManualPriceGrid
  // antigo (components/ManualPriceGrid.tsx:33-42), perdido na fusao com o
  // workspace e restaurado aqui, agora por card em vez de por linha de tabela.
  useEffect(() => {
    if (!focused || !cardRef.current) return;
    cardRef.current.scrollIntoView?.({ behavior: "smooth", block: "center" });
    // Foca especificamente o input de "Valor desejado" (nao o de "Custo") -
    // o handoff de finalista e sobre confirmar o preco, nao o custo.
    cardRef.current
      .querySelector<HTMLInputElement>('input[aria-label^="Valor desejado de "]')
      ?.focus({ preventScroll: true });
  }, [focused]);

  return (
    <PricingCardShell
      ref={cardRef}
      focused={focused}
      checked={checked}
      onCheckboxClick={onCheckboxClick}
      onToggle={() => onToggle(!checked)}
      checkboxLabel={`Selecionar ${product.name} para gerar precificação`}
      thumbnail={product.thumbnail}
      title={product.name}
      subtitle={product.sku ? `SKU ${product.sku}` : "Sem SKU"}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input aria-label={`Custo de ${product.name}`} className="mt-1 h-9 w-28 tabular-nums" inputMode="decimal"
            value={editedCost ?? (product.cost != null ? String(product.cost) : "")}
            onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} />
          {costError && <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">{costError}</p>}
        </label>
        {showDesiredPrice && (
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Valor desejado (líquido)
            <Input aria-label={`Valor desejado de ${product.name}`} className="mt-1 h-9 w-32 tabular-nums" inputMode="decimal"
              value={desiredPrice} onChange={(event) => onDesiredPriceChange(event.target.value)} />
          </label>
        )}
      </div>
    </PricingCardShell>
  );
}

function DecidedMlCard({
  result, approval, candidate, action, error, competitorSet, checked, onCheckboxClick, onToggle,
  onApprove, onRevoke, onResultUpdated, onCompetitorSetChange, onApprovalCandidate, onReviewCompetitors,
  editedCost, costError, onEditCost, onCommitCost
}: {
  result: PricingWorkspaceResult;
  approval: MarketplaceApproval | undefined;
  candidate: MlApprovalCandidate | null;
  action: ApprovalAction | undefined;
  error: string | undefined;
  competitorSet: PricingCompetitorSetData;
  editedCost: string | undefined;
  costError: string | undefined;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  onApprove: () => void;
  onRevoke: () => void;
  onResultUpdated: (next: PricingWorkspaceResult) => void;
  onCompetitorSetChange: (next: PricingCompetitorSetData) => void;
  onApprovalCandidate: (candidate: MlApprovalCandidate) => void;
  onReviewCompetitors: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [simulatedPrice, setSimulatedPrice] = useState<number | null>(result.suggestedPrice);
  const [candidateContext, setCandidateContext] = useState<string | null>(null);
  const currentCandidateContext = `${result.id}:${result.categoryRevision}`;
  const currentCandidate = candidateContext === currentCandidateContext ? candidate : null;

  useEffect(() => {
    setSimulatedPrice(result.suggestedPrice);
  }, [result.id, result.suggestedPrice]);

  const handleApprovalCandidate = useCallback((next: MlApprovalCandidate) => {
    setCandidateContext(currentCandidateContext);
    onApprovalCandidate(next);
  }, [currentCandidateContext, onApprovalCandidate]);

  const decision = toPricingDecision(result);
  const approved = approval?.status === "approved";
  const approvalEligible = isConfirmedMlPricingCategory(result.categoryStatus);
  const canApprove = approvalEligible && currentCandidate?.status === "ready" && !action;
  const situation = approvalSituation({ approval, approvalEligible, selected: checked, linked: Boolean(result.productReview?.blingProductId) });
  const listing = listingTypePresentation(result.listingTypeId);
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0] ?? null;
  const taxas = result.suggestedPrice != null && decision.netReceivable != null ? result.suggestedPrice - decision.netReceivable : null;
  const margin = marginPercentValue(decision.profit, result.suggestedPrice);

  return (
    <PricingCardShell
      checked={checked}
      onCheckboxClick={onCheckboxClick}
      onToggle={() => onToggle(!checked)}
      checkboxLabel={approved ? `Selecionar ${result.productName} para envio ao Bling` : `Selecionar ${result.productName} para gerar precificação`}
      thumbnail={thumbnail}
      title={result.productName}
      subtitle={`${result.sku ? `SKU ${result.sku}` : "Sem SKU"}${result.variationCount > 0 ? ` · ${result.variationCount === 1 ? "1 variação" : `${result.variationCount} variações`}` : ""}`}
    >
      {/* Custo editavel tambem no card decidido, igual Shopee/TikTok: pra
          ajustar o custo antes de regerar o preco o operador edita aqui
          mesmo, sem sair pra tela do produto (achado Important #3 da
          revisao final - paridade entre os 3 paineis). */}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input className="mt-1 h-9 w-28 tabular-nums" aria-label={`Custo de ${result.productName}`} inputMode="decimal"
            value={editedCost ?? (result.cost == null ? "" : String(result.cost))}
            onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} disabled={Boolean(action)} />
          {costError && <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">{costError}</p>}
        </label>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        <Field label="Anúncio">{listing.label} · frete {result.buyerFreeShipping ? "grátis" : "pago pelo comprador"}</Field>
        <Field label="Preço recomendado">{money(result.suggestedPrice)}</Field>
        <Field label="Taxas">{taxas != null ? money(taxas) : "—"}</Field>
        <Field label="Você recebe">{decision.netReceivable != null ? money(decision.netReceivable) : "—"}</Field>
        <Field label="Lucro"><span style={{ color: profitColor(decision.profit) }}>{decision.profit != null ? money(decision.profit) : "—"}</span></Field>
        <Field label="Margem">{formatPercentValue(margin)}</Field>
        <Field label="Situação">
          <span style={{ color: situation.color }}>{situation.label}</span>
          {error && <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">{error}</p>}
        </Field>
      </div>
      <div className="mt-3 flex items-center gap-2">
        {approved ? (
          <Button variant="secondary" className="h-9 whitespace-nowrap px-3" disabled={Boolean(action)} onClick={onRevoke}>
            {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
            {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
          </Button>
        ) : (
          <Button className="h-9 whitespace-nowrap px-3" disabled={!canApprove} onClick={onApprove}>
            {action === "approve" && <Loader2 size={15} className="animate-spin" />}
            {action === "approve" ? "Aprovando..." : currentCandidate?.status === "ready" && currentCandidate.source === "simulated" ? "Aprovar preço simulado" : "Aprovar preço"}
          </Button>
        )}
        <button type="button" className="focus-ring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-[color:var(--panel-inset)]"
          onClick={() => setOpen((value) => !value)} aria-label={`Detalhes de ${result.productName}`} aria-expanded={open}>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>
      {open && (
        <div className="mt-4 border-t pt-4" style={{ borderColor: "var(--line)" }}>
          {result.error ? (
            <p className="text-sm font-medium" style={{ color: "var(--danger)" }}>{result.error}</p>
          ) : (
            <div className="grid gap-4">
              <MlCategoryConfirmation result={result} busy={Boolean(action)} onUpdated={onResultUpdated} />
              <MlMarketPosition simulatedPrice={simulatedPrice} competitorSet={competitorSet} onReview={onReviewCompetitors} />
              <ProductSimulator key={currentCandidateContext} result={result} onApprovalCandidate={handleApprovalCandidate} onSimulatedPrice={setSimulatedPrice} />
              <MlCouponCalculator result={result} simulatedPrice={simulatedPrice} />
            </div>
          )}
        </div>
      )}
    </PricingCardShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs" style={{ color: "var(--muted)" }}>{label}</p>
      {/* div, nao p: "children" as vezes inclui outro <p> (ex. mensagem de
          erro do card "Situação") - um <p> como wrapper gerava <p> aninhado
          em <p>, HTML invalido (achado pre-existente das revisoes de ML e
          Shopee, corrigido junto com a Tarefa 7). */}
      <div className="mt-0.5 tabular-nums" style={{ color: "var(--ink)" }}>{children}</div>
    </div>
  );
}

function emptyCompetitorSetFor(result: PricingWorkspaceResult): PricingCompetitorSetData {
  return {
    rootProductId: result.productReviewId ?? result.id,
    rootProductName: result.productName,
    status: "needs_review",
    lastRefreshedAt: null,
    version: null,
    hasSuccessfulRefresh: false,
    activeCount: 0,
    capturedAverage: null,
    selections: []
  };
}

function inputNumber(value: string) {
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}
