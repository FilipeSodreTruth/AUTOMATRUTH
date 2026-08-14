"use client";

import { ChevronDown, ChevronRight, ImageOff, Loader2, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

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
  type MlApprovalCandidate,
  type PricingDecisionResult
} from "@/components/PricingDecisionTable";
import { MlCategoryConfirmation } from "@/components/pricing/MlCategoryConfirmation";
import { MlCouponCalculator } from "@/components/MlCouponCalculator";
import { MlMarketPosition } from "@/components/pricing/MlMarketPosition";
import { Input, Button } from "@/components/ui";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { fromJsonString } from "@/lib/json";
import type { MlPricingCategoryStatus } from "@/lib/ml-pricing-category";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { toPricingDecision } from "@/lib/pricing-decision-view";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
import { money } from "@/lib/utils";

export type PricingWorkspaceFilter =
  | "all"
  | "pending"
  | "alerts"
  | "approved";

export type PricingWorkspaceResult = PricingDecisionResult & {
  categoryStatus: MlPricingCategoryStatus;
  categoryPath: string | null;
  categorySuggestions: string | null;
  categoryConfirmedAt: string | Date | null;
  categoryRevision: number;
  variationCount: number;
};

export type PricingWorkspaceProps = {
  projectId: string;
  runId: string;
  configuredStoreId?: string | null;
  results: PricingWorkspaceResult[];
  competitorProducts: PricingCompetitorProductSummary[];
};

const FILTERS: Array<{ value: PricingWorkspaceFilter; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "Pendentes" },
  { value: "alerts", label: "Alertas" },
  { value: "approved", label: "Aprovados" }
];

function approvalsFromResults(
  results: PricingWorkspaceResult[]
): Record<string, MarketplaceApproval> {
  return Object.fromEntries(results.flatMap((result) => {
    const approval = result.productReview?.marketplacePriceApprovals[0];
    return approval ? [[result.id, approval]] : [];
  }));
}

function recommendedApprovalCandidate(
  result: PricingWorkspaceResult
): MlApprovalCandidate | null {
  const buyerShippingStatus = result.buyerFreeShipping
    ? "free"
    : "paid_by_buyer";
  const scenario = result.scenarios?.find((item) =>
    item.id &&
    item.listingTypeId === result.listingTypeId &&
    item.buyerShippingStatus === buyerShippingStatus &&
    item.suggestedPrice === result.suggestedPrice &&
    item.quoteConfidence !== "unavailable"
  );
  if (!scenario?.id || scenario.suggestedPrice == null) return null;
  return {
    status: "ready",
    source: "recommended",
    approvedPriceCents: Math.round(scenario.suggestedPrice * 100),
    pricingListingScenarioId: scenario.id
  };
}

function sameApprovalCandidate(
  left: MlApprovalCandidate | undefined,
  right: MlApprovalCandidate
) {
  if (!left || left.status !== right.status) return false;
  if (left.status !== "ready" || right.status !== "ready") return true;
  return left.source === right.source &&
    left.approvedPriceCents === right.approvedPriceCents &&
    left.pricingListingScenarioId === right.pricingListingScenarioId;
}

function hasWorkspaceAlert(result: PricingWorkspaceResult) {
  const decision = toPricingDecision(result);
  const buyerShippingStatus = result.buyerFreeShipping
    ? "free"
    : "paid_by_buyer";
  const currentScenario = result.scenarios?.find((scenario) =>
    scenario.listingTypeId === result.listingTypeId &&
    scenario.buyerShippingStatus === buyerShippingStatus &&
    scenario.suggestedPrice === result.suggestedPrice
  );
  return (
    !isConfirmedMlPricingCategory(result.categoryStatus) ||
    !currentScenario ||
    currentScenario.quoteConfidence === "unavailable" ||
    (decision.profit != null && decision.profit < 0) ||
    decision.status === "Acima do mercado"
  );
}

export function filterWorkspaceResults(
  results: PricingWorkspaceResult[],
  filter: PricingWorkspaceFilter,
  query: string,
  approvals: Record<string, MarketplaceApproval>
): PricingWorkspaceResult[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return results
    .filter((result) => {
      const approved = approvals[result.id]?.status === "approved";
      if (filter === "pending") return !approved;
      if (filter === "approved") return approved;
      if (filter === "alerts") return hasWorkspaceAlert(result);
      return true;
    })
    .filter((result) =>
      !normalizedQuery ||
      `${result.productName} ${result.sku || ""}`
        .toLocaleLowerCase()
        .includes(normalizedQuery)
    );
}

type ApprovalAction = "approve" | "revoke";
const COLUMN_COUNT = 11;

export function PricingWorkspace({
  projectId,
  runId,
  configuredStoreId,
  results,
  competitorProducts
}: PricingWorkspaceProps) {
  const router = useRouter();
  const [workspaceResults, setWorkspaceResults] =
    useState<PricingWorkspaceResult[]>(results);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PricingWorkspaceFilter>("pending");
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(
    () => approvalsFromResults(results)
  );
  const selectionStorageKey = `automatruth:selecao:precificacao-ml:${projectId}:${runId}`;
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(selectionStorageKey))
  );
  const range = useShiftClickRange<string>();
  const [simulationApprovals, setSimulationApprovals] =
    useState<Record<string, MlApprovalCandidate>>({});
  const [competitorSets, setCompetitorSets] = useState<
    Record<string, PricingCompetitorSetData>
  >(() => Object.fromEntries(competitorProducts.map((product) => [
    product.productId,
    product.competitorSet
  ])));
  const [approvalActions, setApprovalActions] =
    useState<Record<string, ApprovalAction>>({});
  const [approvalErrors, setApprovalErrors] =
    useState<Record<string, string>>({});
  const [competitorsOpenId, setCompetitorsOpenId] = useState<string | null>(null);
  const approvalContext = `${projectId}:${runId}`;
  const approvalContextRef = useRef(approvalContext);
  approvalContextRef.current = approvalContext;
  const approvalOperationsRef = useRef(new Map<string, {
    token: number;
    controller: AbortController;
  }>());
  const approvalTokenRef = useRef(0);
  const lastResetContextRef = useRef<string | null>(null);

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedApprovalIds]);
  }, [selectionStorageKey, selectedApprovalIds]);

  const visibleResults = useMemo(
    () => filterWorkspaceResults(workspaceResults, filter, query, approvals),
    [approvals, filter, query, workspaceResults]
  );

  useEffect(() => {
    const previousContext = lastResetContextRef.current;
    lastResetContextRef.current = approvalContext;
    if (previousContext === null || previousContext === approvalContext) {
      return; // primeira montagem, ou StrictMode rodando o efeito 2x em dev sem
               // troca real de contexto - nao reseta, a selecao ja foi
               // corretamente inicializada (do sessionStorage ou vazia) pelo
               // useState lazy initializer. So reseta quando o contexto
               // REALMENTE mudou (navegou pra outro projeto/rodada).
    }
    setWorkspaceResults(results);
    for (const operation of approvalOperationsRef.current.values()) {
      operation.controller.abort();
    }
    approvalOperationsRef.current.clear();
    setSelectedApprovalIds(new Set());
    setApprovalActions({});
    setApprovalErrors({});
    setSimulationApprovals({});
    setCompetitorsOpenId(null);
  }, [approvalContext]);

  useEffect(() => {
    for (const operation of approvalOperationsRef.current.values()) {
      operation.controller.abort();
    }
    approvalOperationsRef.current.clear();
    const nextApprovals = approvalsFromResults(results);
    setApprovals(nextApprovals);
    setApprovalActions({});
    setApprovalErrors({});
    setSelectedApprovalIds((current) => new Set(
      [...current].filter((approvalId) =>
        Object.values(nextApprovals).some((approval) =>
          approval.id === approvalId && approval.status === "approved"
        ))
    ));
  }, [results]);

  useEffect(() => {
    setCompetitorSets(Object.fromEntries(competitorProducts.map((product) => [
      product.productId,
      product.competitorSet
    ])));
  }, [competitorProducts]);

  async function runApprovalAction(
    resultId: string,
    action: ApprovalAction,
    request: (signal: AbortSignal) => Promise<void>
  ) {
    if (approvalOperationsRef.current.has(resultId)) return;
    const requestContext = approvalContext;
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
        approvalContextRef.current === requestContext &&
        approvalOperationsRef.current.get(resultId)?.token === token
      ) {
        setApprovalErrors((current) => ({
          ...current,
          [resultId]: error instanceof Error
            ? error.message
            : "Não foi possível atualizar a aprovação."
        }));
      }
    } finally {
      if (
        approvalContextRef.current === requestContext &&
        approvalOperationsRef.current.get(resultId)?.token === token
      ) {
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
    const candidate =
      simulationApprovals[result.id] ??
      recommendedApprovalCandidate(result);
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
      if (
        !response.ok ||
        !data?.ok ||
        data.approval?.status !== "approved"
      ) {
        throw new Error(data?.error || "Não foi possível aprovar o preço.");
      }
      if (signal.aborted) return;
      setApprovals((current) => ({
        ...current,
        [result.id]: {
          id: data.approval.id,
          status: data.approval.status,
          approvedPriceCents: data.approval.approvedPriceCents
        }
      }));
      router.refresh();
    });
  }

  async function revoke(resultId: string, approval: MarketplaceApproval) {
    await runApprovalAction(resultId, "revoke", async (signal) => {
      const response = await fetch(`/api/pricing/approvals/${approval.id}`, {
        method: "DELETE",
        signal
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível retirar a aprovação.");
      }
      if (signal.aborted) return;
      setApprovals((current) => {
        const next = { ...current };
        delete next[resultId];
        return next;
      });
      setSelectedApprovalIds((current) => {
        const next = new Set(current);
        next.delete(approval.id);
        return next;
      });
      router.refresh();
    });
  }

  const publisherSelections = useMemo(
    () => workspaceResults.flatMap((result): BlingPublisherSelection[] => {
      const approval = approvals[result.id];
      if (
        !result.productReviewId ||
        approval?.status !== "approved" ||
        !selectedApprovalIds.has(approval.id)
      ) {
        return [];
      }
      return [{
        approvalId: approval.id,
        productReviewId: result.productReviewId
      }];
    }),
    [approvals, selectedApprovalIds, workspaceResults]
  );

  const competitorsOpenResult = competitorsOpenId
    ? workspaceResults.find((result) => result.id === competitorsOpenId) ?? null
    : null;

  return (
    <section className="mt-7" aria-labelledby="pricing-workspace-title">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h2 id="pricing-workspace-title" className="text-lg font-semibold" style={{ color: "var(--ink)" }}>
            Decisões de preço
          </h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Custo, mercado e retorno estimado por venda.
          </p>
        </div>
        <label className="relative block w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" size={16} style={{ color: "var(--muted)" }} />
          <Input
            aria-label="Buscar produto ou SKU"
            className="h-10 w-full pl-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar produto ou SKU"
          />
        </label>
      </div>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Filtros do workspace">
        {FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setFilter(item.value)}
            className="h-8 shrink-0 rounded-md border px-3 text-sm font-medium transition-colors"
            style={{
              borderColor: filter === item.value ? "var(--ink)" : "var(--line)",
              background: filter === item.value ? "var(--ink)" : "transparent",
              color: filter === item.value ? "var(--panel)" : "var(--muted)"
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        className="mt-4 overflow-x-auto rounded-card border"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <table className="w-full min-w-[1280px] text-left text-sm">
          <thead style={{ background: "var(--panel-inset)" }}>
            <tr>
              <Header className="w-12">Selecionar</Header>
              <Header>Produto / SKU</Header>
              <Header>Anúncio e frete</Header>
              <Header>Custo</Header>
              <Header>Preço recomendado</Header>
              <Header>Taxas</Header>
              <Header>Você recebe</Header>
              <Header>Lucro</Header>
              <Header>Margem</Header>
              <Header>Situação</Header>
              <Header>Ação</Header>
            </tr>
          </thead>
          <tbody>
            {visibleResults.length === 0 ? (
              <tr>
                <td colSpan={COLUMN_COUNT} className="px-4 py-10 text-center text-sm" style={{ color: "var(--muted)" }}>
                  Nenhum produto encontrado neste filtro.
                </td>
              </tr>
            ) : visibleResults.map((result, index) => (
              <WorkspaceRow
                key={result.id}
                result={result}
                zebra={index % 2 === 1}
                approval={approvals[result.id]}
                candidate={simulationApprovals[result.id] ?? recommendedApprovalCandidate(result)}
                action={approvalActions[result.id]}
                error={approvalErrors[result.id]}
                competitorSet={
                  competitorSets[result.productReviewId ?? ""] ??
                  emptyCompetitorSet(result)
                }
                selectedApprovalIds={selectedApprovalIds}
                onCheckboxClick={range.onCheckboxClick}
                onToggleSelection={(approval) => {
                  const checked = !selectedApprovalIds.has(approval.id);
                  const orderedApprovalIds = visibleResults
                    .map((r) => approvals[r.id]?.id)
                    .filter((id): id is string => Boolean(id));
                  const ids = range.resolveRangeIds(approval.id, orderedApprovalIds);
                  setSelectedApprovalIds((current) => {
                    const next = new Set(current);
                    for (const id of ids) {
                      if (checked) next.add(id);
                      else next.delete(id);
                    }
                    return next;
                  });
                }}
                onApprove={() => void approve(result)}
                onRevoke={() => {
                  const approval = approvals[result.id];
                  if (approval) void revoke(result.id, approval);
                }}
                onResultUpdated={(next) =>
                  setWorkspaceResults((current) => current.map((item) =>
                    item.id === next.id ? next : item))}
                onCompetitorSetChange={(next) =>
                  setCompetitorSets((current) => ({
                    ...current,
                    [next.rootProductId]: next
                  }))}
                onApprovalCandidate={(candidate) =>
                  setSimulationApprovals((current) =>
                    sameApprovalCandidate(current[result.id], candidate)
                      ? current
                      : { ...current, [result.id]: candidate })}
                onReviewCompetitors={() => setCompetitorsOpenId(result.id)}
              />
            ))}
          </tbody>
        </table>
      </div>

      <BlingPricePublisher
        projectId={projectId}
        marketplace="mercado_livre"
        selections={publisherSelections}
        configuredStoreId={configuredStoreId}
        contextToken={runId}
        onRetainSelections={(approvalIds) =>
          setSelectedApprovalIds(new Set(approvalIds))}
      />

      {competitorsOpenResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "var(--overlay)" }}
          role="dialog"
          aria-modal="true"
          aria-label={`Concorrentes de ${competitorsOpenResult.productName}`}
        >
          <div
            className="max-h-[90vh] w-full max-w-5xl overflow-auto rounded-card border"
            style={{ borderColor: "var(--line)", background: "var(--panel)" }}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
              <h4 className="font-semibold" style={{ color: "var(--ink)" }}>
                Concorrentes de {competitorsOpenResult.productName}
              </h4>
              <button
                type="button"
                aria-label="Fechar concorrentes"
                className="focus-ring rounded-full p-2"
                onClick={() => setCompetitorsOpenId(null)}
              >
                <X size={18} />
              </button>
            </div>
            <PricingCompetitorSetPanel
              key={competitorsOpenResult.productReviewId ?? competitorsOpenResult.id}
              productId={
                competitorSets[competitorsOpenResult.productReviewId ?? ""]?.rootProductId ??
                (competitorsOpenResult.productReviewId ?? competitorsOpenResult.id)
              }
              productName={competitorsOpenResult.productName}
              initialSet={
                competitorSets[competitorsOpenResult.productReviewId ?? ""] ??
                emptyCompetitorSet(competitorsOpenResult)
              }
              onSetChange={(next) =>
                setCompetitorSets((current) => ({
                  ...current,
                  [next.rootProductId]: next
                }))}
              presentation="dialog"
            />
          </div>
        </div>
      )}
    </section>
  );
}

function WorkspaceRow({
  result,
  zebra,
  approval,
  candidate,
  action,
  error,
  competitorSet,
  selectedApprovalIds,
  onCheckboxClick,
  onToggleSelection,
  onApprove,
  onRevoke,
  onResultUpdated,
  onCompetitorSetChange,
  onApprovalCandidate,
  onReviewCompetitors
}: {
  result: PricingWorkspaceResult;
  zebra: boolean;
  approval: MarketplaceApproval | undefined;
  candidate: MlApprovalCandidate | null;
  action: ApprovalAction | undefined;
  error: string | undefined;
  competitorSet: PricingCompetitorSetData;
  selectedApprovalIds: Set<string>;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggleSelection: (approval: MarketplaceApproval) => void;
  onApprove: () => void;
  onRevoke: () => void;
  onResultUpdated: (next: PricingWorkspaceResult) => void;
  onCompetitorSetChange: (next: PricingCompetitorSetData) => void;
  onApprovalCandidate: (candidate: MlApprovalCandidate) => void;
  onReviewCompetitors: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [simulatedPrice, setSimulatedPrice] = useState<number | null>(
    result.suggestedPrice
  );
  const [candidateContext, setCandidateContext] = useState<string | null>(null);
  const currentCandidateContext = `${result.id}:${result.categoryRevision}`;
  const currentCandidate = candidateContext === currentCandidateContext
    ? candidate
    : null;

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
  const selectable = approved;
  const selected = Boolean(
    selectable && approval && selectedApprovalIds.has(approval.id)
  );
  const canApprove =
    approvalEligible &&
    currentCandidate?.status === "ready" &&
    !action;
  const situation = approvalSituation({
    approval,
    approvalEligible,
    selected,
    linked: Boolean(result.productReview?.blingProductId)
  });
  const listing = listingTypePresentation(result.listingTypeId);
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0];
  const taxas = result.suggestedPrice != null && decision.netReceivable != null
    ? result.suggestedPrice - decision.netReceivable
    : null;
  const margin = marginPercentValue(decision.profit, result.suggestedPrice);
  const rowBackground = zebra ? "var(--panel-inset)" : "transparent";

  return (
    <>
      <tr className="border-t align-top" style={{ borderColor: "var(--line)", background: rowBackground }}>
        <Cell>
          <input
            type="checkbox"
            aria-label={`Selecionar aprovação de ${result.productName}`}
            checked={selected}
            disabled={!selectable}
            onClick={onCheckboxClick}
            onChange={() => approval && onToggleSelection(approval)}
          />
        </Cell>
        <Cell>
          <div className="flex min-w-0 items-center gap-3">
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md" style={{ background: "var(--line)" }}>
              {thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbnail} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center"><ImageOff size={16} style={{ color: "var(--muted)" }} /></div>
              )}
            </div>
            <div className="min-w-0">
              <p className="font-medium" style={{ color: "var(--ink)" }}>
                {result.productName}
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
                {result.sku ? `SKU ${result.sku}` : "Sem SKU"}
                {result.variationCount > 0 &&
                  ` · ${result.variationCount === 1 ? "1 variação" : `${result.variationCount} variações`}`}
              </p>
            </div>
          </div>
        </Cell>
        <Cell>
          <p className="font-medium" style={{ color: "var(--ink)" }}>{listing.label}</p>
          <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
            Frete: {result.buyerFreeShipping ? "grátis" : "pago pelo comprador"}
          </p>
        </Cell>
        <Cell>{money(result.cost)}</Cell>
        <Cell>{money(result.suggestedPrice)}</Cell>
        <Cell>{taxas != null ? money(taxas) : "—"}</Cell>
        <Cell>{decision.netReceivable != null ? money(decision.netReceivable) : "—"}</Cell>
        <Cell>
          <span style={{ color: profitColor(decision.profit) }}>
            {decision.profit != null ? money(decision.profit) : "—"}
          </span>
        </Cell>
        <Cell>{formatPercentValue(margin)}</Cell>
        <Cell>
          <p className="font-medium" style={{ color: situation.color }}>
            {situation.label}
          </p>
          {error && (
            <p className="mt-1 max-w-52 text-xs text-[color:var(--danger)]" role="alert">
              {error}
            </p>
          )}
        </Cell>
        <Cell>
          <div className="flex items-center gap-2">
            {approved ? (
              <Button
                variant="secondary"
                className="h-9 whitespace-nowrap px-3"
                disabled={Boolean(action)}
                onClick={onRevoke}
              >
                {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
                {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
              </Button>
            ) : (
              <Button
                className="h-9 whitespace-nowrap px-3"
                disabled={!canApprove}
                onClick={onApprove}
              >
                {action === "approve" && <Loader2 size={15} className="animate-spin" />}
                {action === "approve"
                  ? "Aprovando..."
                  : currentCandidate?.status === "ready" &&
                      currentCandidate.source === "simulated"
                    ? "Aprovar preço simulado"
                    : "Aprovar preço"}
              </Button>
            )}
            <button
              type="button"
              className="focus-ring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-[color:var(--panel-inset)]"
              onClick={() => setOpen((value) => !value)}
              aria-label={`Detalhes de ${result.productName}`}
              aria-expanded={open}
            >
              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          </div>
        </Cell>
      </tr>
      {open && (
        <tr className="border-t" style={{ borderColor: "var(--line)", background: rowBackground }}>
          <td colSpan={COLUMN_COUNT} className="p-0">
            <div className="px-4 py-4" style={{ background: "var(--panel-inset)" }}>
              {result.error ? (
                <p className="text-sm font-medium" style={{ color: "var(--danger)" }}>{result.error}</p>
              ) : (
                <div className="grid gap-4">
                  <MlCategoryConfirmation
                    result={result}
                    busy={Boolean(action)}
                    onUpdated={onResultUpdated}
                  />
                  <MlMarketPosition
                    simulatedPrice={simulatedPrice}
                    competitorSet={competitorSet}
                    onReview={onReviewCompetitors}
                  />
                  <ProductSimulator
                    key={currentCandidateContext}
                    result={result}
                    onApprovalCandidate={handleApprovalCandidate}
                    onSimulatedPrice={setSimulatedPrice}
                  />
                  <MlCouponCalculator result={result} />
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function approvalSituation({
  approval,
  approvalEligible,
  selected,
  linked
}: {
  approval: MarketplaceApproval | undefined;
  approvalEligible: boolean;
  selected: boolean;
  linked: boolean;
}) {
  if (approval?.status === "stale") {
    return { label: "Aprovação desatualizada", color: "var(--danger)" };
  }
  if (!approval || approval.status !== "approved") {
    return approvalEligible
      ? { label: "Aguardando aprovação", color: "var(--muted)" }
      : { label: "Confirme a categoria para aprovar", color: "var(--warn)" };
  }
  if (!linked) {
    return { label: "Não vinculado no Bling", color: "var(--warn)" };
  }
  if (selected) {
    return { label: "Pronto para enviar", color: "var(--ok)" };
  }
  return { label: "Aprovado", color: "var(--ok)" };
}

function marginPercentValue(profit: number | null, price: number | null) {
  if (profit == null || price == null || price <= 0) return null;
  return (profit / price) * 100;
}

function formatPercentValue(value: number | null) {
  if (value == null) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value / 100);
}

function profitColor(profit: number | null) {
  return profit != null && profit <= 0 ? "var(--danger)" : "var(--ok)";
}

function Header({
  children,
  className = ""
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      className={`whitespace-nowrap px-3 py-3 text-xs font-semibold ${className}`}
      style={{ color: "var(--muted)" }}
    >
      {children}
    </th>
  );
}

function Cell({ children }: { children: React.ReactNode }) {
  return (
    <td className="px-3 py-4 tabular-nums align-top" style={{ color: "var(--ink)" }}>
      {children}
    </td>
  );
}

function emptyCompetitorSet(
  result: PricingWorkspaceResult
): PricingCompetitorSetData {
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
