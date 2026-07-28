"use client";

import { Loader2, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import type { PricingCompetitorSetData } from "@/components/PricingCompetitorSetPanel";
import type { PricingCompetitorProductSummary } from "@/components/PricingCompetitorSetQueue";
import {
  ProductSimulator,
  MarketplaceApproval,
  type MlApprovalCandidate,
  type PricingDecisionResult
} from "@/components/PricingDecisionTable";
import { PricingProductList } from "@/components/pricing/PricingProductList";
import { Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";
import type { MlPricingCategoryStatus } from "@/lib/ml-pricing-category";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { toPricingDecision } from "@/lib/pricing-decision-view";

export type PricingWorkspaceFilter =
  | "all"
  | "pending"
  | "alerts"
  | "approved";

export type PricingWorkspaceResult = PricingDecisionResult & {
  categoryStatus: MlPricingCategoryStatus;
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

export function PricingWorkspace({
  projectId,
  runId,
  configuredStoreId,
  results,
  competitorProducts
}: PricingWorkspaceProps) {
  const router = useRouter();
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PricingWorkspaceFilter>("pending");
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(
    () => approvalsFromResults(results)
  );
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set()
  );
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
  const approvalContext = `${projectId}:${runId}`;
  const approvalContextRef = useRef(approvalContext);
  approvalContextRef.current = approvalContext;
  const approvalOperationsRef = useRef(new Map<string, {
    token: number;
    controller: AbortController;
  }>());
  const approvalTokenRef = useRef(0);

  const visibleResults = useMemo(
    () => filterWorkspaceResults(results, filter, query, approvals),
    [approvals, filter, query, results]
  );
  const selectedResult = visibleResults.find(
    (result) => result.id === selectedResultId
  ) ?? visibleResults[0] ?? null;
  const selectedIndex = selectedResult
    ? visibleResults.findIndex((result) => result.id === selectedResult.id)
    : -1;

  useEffect(() => {
    setSelectedResultId((current) =>
      visibleResults.some((result) => result.id === current)
        ? current
        : visibleResults[0]?.id ?? null
    );
  }, [visibleResults]);

  useEffect(() => {
    for (const operation of approvalOperationsRef.current.values()) {
      operation.controller.abort();
    }
    approvalOperationsRef.current.clear();
    setSelectedApprovalIds(new Set());
    setApprovalActions({});
    setApprovalErrors({});
    setSimulationApprovals({});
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
    () => results.flatMap((result): BlingPublisherSelection[] => {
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
    [approvals, results, selectedApprovalIds]
  );

  const selectedApproval = selectedResult
    ? approvals[selectedResult.id]
    : undefined;
  const selectedApproved = selectedApproval?.status === "approved";
  const selectedCandidate = selectedResult
    ? simulationApprovals[selectedResult.id] ??
      recommendedApprovalCandidate(selectedResult)
    : null;
  const selectedAction = selectedResult
    ? approvalActions[selectedResult.id]
    : undefined;

  return (
    <section className="mt-7" aria-labelledby="pricing-workspace-title">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h2 id="pricing-workspace-title" className="text-lg font-semibold" style={{ color: "var(--ink)" }}>
            Revisão de preços
          </h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Selecione um produto para revisar preço, mercado e publicação.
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

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(260px,32%)_minmax(0,1fr)]">
        <Panel variant="flat" className="overflow-hidden">
          <PricingProductList
            results={visibleResults}
            selectedResultId={selectedResult?.id ?? null}
            onSelect={setSelectedResultId}
          />
        </Panel>

        {selectedResult ? (
          <Panel
            variant="flat"
            className="min-w-0 p-4"
            aria-label={`Revisão de ${selectedResult.productName}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold" style={{ color: "var(--ink)" }}>
                  {selectedResult.productName}
                </h3>
                <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
                  {selectedResult.sku ? `SKU ${selectedResult.sku}` : "Sem SKU"}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  className="h-9 px-3"
                  disabled={selectedIndex <= 0}
                  onClick={() => setSelectedResultId(
                    visibleResults[selectedIndex - 1]?.id ?? selectedResult.id
                  )}
                >
                  Anterior
                </Button>
                <Button
                  variant="secondary"
                  className="h-9 px-3"
                  disabled={selectedIndex >= visibleResults.length - 1}
                  onClick={() => setSelectedResultId(
                    visibleResults[selectedIndex + 1]?.id ?? selectedResult.id
                  )}
                >
                  Próximo
                </Button>
              </div>
            </div>

            <div className="mt-4">
              <ProductSimulator
                key={selectedResult.id}
                result={selectedResult}
                onApprovalCandidate={(candidate) =>
                  setSimulationApprovals((current) =>
                    sameApprovalCandidate(
                      current[selectedResult.id],
                      candidate
                    )
                      ? current
                      : {
                          ...current,
                          [selectedResult.id]: candidate
                        })}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t pt-4" style={{ borderColor: "var(--line)" }}>
              <input
                type="checkbox"
                aria-label={`Selecionar aprovação de ${selectedResult.productName}`}
                checked={Boolean(
                  selectedApproved &&
                  selectedApprovalIds.has(selectedApproval.id)
                )}
                disabled={!selectedApproved}
                onChange={() => {
                  if (!selectedApproval || selectedApproval.status !== "approved") return;
                  setSelectedApprovalIds((current) => {
                    const next = new Set(current);
                    if (next.has(selectedApproval.id)) next.delete(selectedApproval.id);
                    else next.add(selectedApproval.id);
                    return next;
                  });
                }}
              />
              <p className="min-w-48 flex-1 text-sm" style={{ color: "var(--muted)" }}>
                {selectedApproved ? "Aprovado" : "Aguardando aprovação"}
              </p>
              {selectedApproved ? (
                <Button
                  variant="secondary"
                  className="h-9 px-3"
                  disabled={Boolean(selectedAction)}
                  onClick={() => void revoke(selectedResult.id, selectedApproval)}
                >
                  {selectedAction === "revoke" && <Loader2 size={15} className="animate-spin" />}
                  {selectedAction === "revoke" ? "Retirando..." : "Retirar aprovação"}
                </Button>
              ) : (
                <Button
                  className="h-9 px-3"
                  disabled={
                    selectedCandidate?.status !== "ready" ||
                    Boolean(selectedAction)
                  }
                  onClick={() => void approve(selectedResult)}
                >
                  {selectedAction === "approve" && <Loader2 size={15} className="animate-spin" />}
                  {selectedAction === "approve"
                    ? "Aprovando..."
                    : selectedCandidate?.status === "ready" &&
                        selectedCandidate.source === "simulated"
                      ? "Aprovar preço simulado"
                      : "Aprovar preço"}
                </Button>
              )}
            </div>
            {approvalErrors[selectedResult.id] && (
              <p className="mt-2 text-xs text-[color:var(--danger)]" role="alert">
                {approvalErrors[selectedResult.id]}
              </p>
            )}
            {competitorSets[selectedResult.productReviewId ?? ""] && null}
          </Panel>
        ) : (
          <Panel variant="flat" className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>
            Nenhum produto disponível para revisão.
          </Panel>
        )}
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
    </section>
  );
}
