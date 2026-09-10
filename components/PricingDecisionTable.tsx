"use client";

import { ChevronDown, ChevronRight, ImageOff, Loader2, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";

import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import { MlCouponCalculator } from "@/components/MlCouponCalculator";
import { PricingCompetitorReview } from "@/components/PricingCompetitorReview";
import { Chip, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";
import { fromJsonString } from "@/lib/json";
import { toPricingDecision, type PricingDecision, type PricingDecisionInput } from "@/lib/pricing-decision-view";
import type { Tone } from "@/lib/hud";
import { money, parseBrazilianNumber } from "@/lib/utils";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";

export type PricingDecisionResult = PricingDecisionInput & {
  id: string;
  productReviewId?: string | null;
  productName: string;
  sku: string | null;
  categoryName: string | null;
  categoryId: string | null;
  currentPrice: number | null;
  simulatedPrice?: number | null;
  competitorMin: number | null;
  competitorMax: number | null;
  marketplaceFeePercent: number | null;
  fixedFeeAmount: number | null;
  sellerReputation?: string | null;
  buyerFreeShipping: boolean;
  scenarios?: Array<{
    id?: string;
    listingTypeId: string;
    suggestedPrice: number | null;
    marketplaceFeePercent: number | null;
    marketplaceFeeAmount: number | null;
    fixedFeeAmount: number | null;
    shippingCostAmount: number | null;
    taxAmount: number | null;
    extraFeeAmount: number | null;
    netReceivable: number | null;
    netProfit: number | null;
    netMarginPercent: number | null;
    buyerShippingStatus: string | null;
    mandatoryFreeShipping?: boolean;
    quoteSource?: string | null;
    billableWeightG?: number | null;
    shippingDiscountRate?: number | null;
    shippingDiscountType?: string | null;
    shippingPromotedAmount?: number | null;
    quoteConfidence: string;
    missingContext: string | null;
  }>;
  listingTypeId: string | null;
  competitors: any[];
  productReview?: {
    blingProductId: string | null;
    ownImages?: string | null;
    marketplacePriceApprovals: MarketplaceApproval[];
  } | null;
};

export type MarketplaceApproval = {
  id: string;
  status: string;
  approvedPriceCents: number;
};

export type MlApprovalCandidate =
  | { status: "updating" | "unavailable" }
  | {
      status: "ready";
      source: "recommended" | "simulated";
      approvedPriceCents: number;
      pricingListingScenarioId: string;
    };

function sameMlApprovalCandidate(
  left: MlApprovalCandidate | undefined,
  right: MlApprovalCandidate
) {
  if (!left || left.status !== right.status) return false;
  if (left.status !== "ready" || right.status !== "ready") return true;
  return left.source === right.source &&
    left.approvedPriceCents === right.approvedPriceCents &&
    left.pricingListingScenarioId === right.pricingListingScenarioId;
}

export function listingTypePresentation(listingTypeId: string | null): { label: string; tone: Tone } {
  if (listingTypeId === "gold_special") return { label: "Clássico", tone: "muted" };
  if (listingTypeId === "gold_pro") return { label: "Premium", tone: "ok" };
  return { label: "Tipo não confirmado", tone: "warn" };
}

export function commissionAmount(totalFeeAmount: number | null, fixedFeeAmount: number | null) {
  if (totalFeeAmount == null) return null;
  return Math.max(0, Number((totalFeeAmount - (fixedFeeAmount || 0)).toFixed(2)));
}

export function scenarioRequiresFreeShipping(
  scenario: { mandatoryFreeShipping?: boolean } | null | undefined
) {
  return scenario?.mandatoryFreeShipping === true;
}

export function findScenario<T extends {
  listingTypeId: string;
  buyerFreeShipping: boolean;
}>(
  scenarios: T[],
  listingTypeId: string,
  buyerFreeShipping: boolean
) {
  return scenarios.find((scenario) =>
    scenario.listingTypeId === listingTypeId &&
    scenario.buyerFreeShipping === buyerFreeShipping
  );
}

export function selectSimulatorScenario<T extends {
  listingTypeId: string;
  buyerFreeShipping: boolean;
}>(
  scenarios: T[],
  listingTypeId: string,
  buyerFreeShipping: boolean
) {
  return findScenario(scenarios, listingTypeId, buyerFreeShipping);
}

export function startSimulationRequest(
  generation: { current: number },
  price: number
) {
  const requestId = ++generation.current;
  return {
    requestId,
    shouldRequest: Number.isFinite(price) && price > 0
  };
}

export function commitSimulationResponse<T>(
  generation: { current: number },
  requestId: number,
  scenarios: T,
  commit: (scenarios: T) => void
) {
  if (requestId !== generation.current) return false;
  commit(scenarios);
  return true;
}

export function settleSimulationLoading(
  generation: { current: number },
  requestId: number,
  setLoading: (loading: boolean) => void
) {
  if (requestId !== generation.current) return false;
  setLoading(false);
  return true;
}

export function simulationQuoteKey(
  price: number,
  listingTypeId: string,
  buyerFreeShipping: boolean
) {
  return JSON.stringify([price, listingTypeId, buyerFreeShipping]);
}

export function simulationQuotePresentation<T>(quote: {
  requestedKey: string;
  quoteKey: string | null;
  status: "ready" | "unavailable";
  error: string | null;
  scenarios: T[];
}) {
  if (quote.requestedKey !== quote.quoteKey) {
    return {
      status: "updating" as const,
      error: null,
      scenarios: [] as T[]
    };
  }
  return {
    status: quote.status,
    error: quote.error,
    scenarios: quote.scenarios
  };
}

export function scheduleSimulationRequest(
  request: () => void,
  delayMs = 550
) {
  const timer = globalThis.setTimeout(request, delayMs);
  return () => globalThis.clearTimeout(timer);
}

export function commitSimulationFailure(
  generation: { current: number },
  requestId: number,
  key: string,
  error: string,
  commit: (quote: {
    key: string;
    status: "unavailable";
    error: string;
    scenarios: never[];
  }) => void
) {
  return commitSimulationResponse(
    generation,
    requestId,
    {
      key,
      status: "unavailable" as const,
      error,
      scenarios: [] as never[]
    },
    commit
  );
}

export function officialBuyerFreeShippingChoice<T extends {
  listingTypeId: string;
  buyerFreeShipping: boolean;
  mandatoryFreeShipping?: boolean;
}>(
  requestedFreeShipping: boolean,
  scenarios: T[],
  listingTypeId: string
) {
  const requestedScenario = findScenario(
    scenarios,
    listingTypeId,
    requestedFreeShipping
  );
  return requestedFreeShipping || scenarioRequiresFreeShipping(requestedScenario);
}

export type PricingFilter = "all" | "ready" | "market" | "missing-competitors" | "errors";
export type PricingDecisionRow = { result: PricingDecisionResult; decision: PricingDecision };

const FILTERS: Array<{ value: PricingFilter; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "ready", label: "Prontos" },
  { value: "market", label: "Revisar mercado" },
  { value: "missing-competitors", label: "Sem concorrente" },
  { value: "errors", label: "Erros" }
];

export function filterPricingDecisions(
  results: PricingDecisionResult[],
  filter: PricingFilter,
  query: string
): PricingDecisionRow[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return results
    .map((result) => ({ result, decision: toPricingDecision(decisionInput(result)) }))
    .filter((row) => matchesFilter(row.decision, filter))
    .filter(({ result }) => !normalizedQuery || `${result.productName} ${result.sku || ""}`.toLocaleLowerCase().includes(normalizedQuery));
}

function decisionInput(result: PricingDecisionResult): PricingDecisionInput {
  if (!hasUnsafeSavedScenario(result)) return result;
  return {
    ...result,
    status: "error",
    error: "Preço salvo abaixo da margem alvo; gere uma nova precificação."
  };
}

function mlApprovalsFromResults(
  results: PricingDecisionResult[]
): Record<string, MarketplaceApproval> {
  return Object.fromEntries(results.flatMap((result) => {
    const approval = result.productReview?.marketplacePriceApprovals[0];
    return approval ? [[result.id, approval]] : [];
  }));
}

function approvalScenario(result: PricingDecisionResult) {
  const buyerShippingStatus = result.buyerFreeShipping
    ? "free"
    : "paid_by_buyer";
  return result.scenarios?.find((scenario) =>
    scenario.listingTypeId === result.listingTypeId &&
    scenario.buyerShippingStatus === buyerShippingStatus &&
    scenario.suggestedPrice === result.suggestedPrice &&
    scenario.quoteConfidence !== "unavailable"
  );
}

function recommendedApprovalCandidate(
  result: PricingDecisionResult
): MlApprovalCandidate | null {
  const scenario = approvalScenario(result);
  if (!scenario?.id || scenario.suggestedPrice == null) return null;
  return {
    status: "ready",
    source: "recommended",
    approvedPriceCents: Math.round(scenario.suggestedPrice * 100),
    pricingListingScenarioId: scenario.id
  };
}

function hasUnsafeSavedScenario(result: PricingDecisionResult) {
  if (!result.scenarios?.length || result.suggestedPrice === null || result.desiredMarginPercent === null) return false;
  const buyerShippingStatus = result.buyerFreeShipping ? "free" : "paid_by_buyer";
  const scenario = result.scenarios.find((item) =>
    item.listingTypeId === result.listingTypeId &&
    item.buyerShippingStatus === buyerShippingStatus &&
    item.suggestedPrice === result.suggestedPrice
  );
  return !scenario || scenario.quoteConfidence === "unavailable" || scenario.netMarginPercent === null || scenario.netMarginPercent < result.desiredMarginPercent;
}

type PricingDecisionTableProps = {
  projectId?: string;
  runId?: string;
  configuredStoreId?: string | null;
  results: PricingDecisionResult[];
};

type ApprovalAction = "approve" | "revoke";

export function PricingDecisionTable({
  projectId,
  runId,
  configuredStoreId,
  results
}: PricingDecisionTableProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<PricingFilter>("all");
  const [query, setQuery] = useState("");
  const approvalContext = `${projectId ?? ""}:${runId ?? ""}`;
  const approvalContextRef = useRef(approvalContext);
  approvalContextRef.current = approvalContext;
  const approvalOperationsRef = useRef(new Map<string, {
    token: number;
    controller: AbortController;
  }>());
  const approvalTokenRef = useRef(0);
  const lastResetContextRef = useRef<string | null>(null);
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(
    () => mlApprovalsFromResults(results)
  );
  const selectionStorageKey = `automatruth:selecao:precificacao-decisao:${approvalContext}`;
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(selectionStorageKey))
  );
  const range = useShiftClickRange<string>();

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedApprovalIds]);
  }, [selectionStorageKey, selectedApprovalIds]);
  const [approvalActions, setApprovalActions] =
    useState<Record<string, ApprovalAction>>({});
  const [approvalErrors, setApprovalErrors] =
    useState<Record<string, string>>({});
  const [simulationApprovals, setSimulationApprovals] =
    useState<Record<string, MlApprovalCandidate>>({});
  const visibleRows = useMemo(() => filterPricingDecisions(results, filter, query), [filter, query, results]);

  useEffect(() => {
    const previousContext = lastResetContextRef.current;
    lastResetContextRef.current = approvalContext;
    if (previousContext === null || previousContext === approvalContext) {
      return; // primeira montagem, ou StrictMode rodando o efeito 2x em dev sem
               // troca real de contexto - nao reseta, a selecao ja foi
               // corretamente inicializada (da memoria ou vazia) pelo
               // useState lazy initializer. So reseta quando o contexto
               // REALMENTE mudou (navegou pra outro projeto/rodada).
    }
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
    const nextApprovals = mlApprovalsFromResults(results);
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

  async function approve(result: PricingDecisionResult) {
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

  return (
    <section className="mt-7" aria-labelledby="pricing-decisions-title">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h2 id="pricing-decisions-title" className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Decisões de preço</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Custo, mercado e retorno estimado por venda.
          </p>
        </div>
        <label className="relative block w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" size={16} style={{ color: "var(--muted)" }} />
          <Input aria-label="Buscar produto ou SKU" className="h-10 w-full pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto ou SKU" />
        </label>
      </div>

      <div className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Filtros de precificacao">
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

      {projectId && (
        <div
          className="mt-4 divide-y rounded-card border"
          style={{ borderColor: "var(--line)" }}
        >
          {results.map((result) => {
            const approval = approvals[result.id];
            const approved = approval?.status === "approved";
            const selectable = approved;
            const selected = Boolean(
              selectable && selectedApprovalIds.has(approval.id)
            );
            const action = approvalActions[result.id];
            const approvalCandidate =
              simulationApprovals[result.id] ??
              recommendedApprovalCandidate(result);
            return (
              <div
                key={result.id}
                className="flex flex-wrap items-center gap-3 px-4 py-3"
              >
                <input
                  type="checkbox"
                  aria-label={`Selecionar aprovação de ${result.productName}`}
                  checked={selected}
                  disabled={!selectable}
                  onClick={range.onCheckboxClick}
                  onChange={() => {
                    if (!approval || approval.status !== "approved") return;
                    const checked = !selectedApprovalIds.has(approval.id);
                    const orderedApprovalIds = results
                      .map((r) => (approvals[r.id]?.status === "approved" ? approvals[r.id].id : null))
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
                />
                <div className="min-w-48 flex-1">
                  <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>
                    {result.productName}
                  </p>
                  <p className="mt-0.5 text-xs" style={{
                    color: approval?.status === "stale"
                      ? "var(--danger)"
                      : approved
                        ? "var(--ok)"
                        : "var(--muted)"
                  }}>
                    {approval?.status === "stale"
                      ? "Aprovação desatualizada"
                      : approved
                        ? selected
                          ? "Pronto para enviar"
                          : result.productReview?.blingProductId
                            ? "Aprovado"
                            : "Não vinculado no Bling"
                        : "Aguardando aprovação"}
                  </p>
                  {approvalErrors[result.id] && (
                    <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">
                      {approvalErrors[result.id]}
                    </p>
                  )}
                </div>
                {approved ? (
                  <Button
                    variant="secondary"
                    className="h-9 px-3"
                    disabled={Boolean(action)}
                    onClick={() => void revoke(result.id, approval)}
                  >
                    {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
                    {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
                  </Button>
                ) : (
                  <Button
                    className="h-9 px-3"
                    disabled={
                      approvalCandidate?.status !== "ready" ||
                      Boolean(action)
                    }
                    onClick={() => void approve(result)}
                  >
                    {action === "approve" && <Loader2 size={15} className="animate-spin" />}
                    {action === "approve"
                      ? "Aprovando..."
                      : approvalCandidate?.status === "ready" &&
                          approvalCandidate.source === "simulated"
                        ? "Aprovar preço simulado"
                        : "Aprovar preço"}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {projectId && (
        <BlingPricePublisher
          projectId={projectId}
          marketplace="mercado_livre"
          selections={publisherSelections}
          configuredStoreId={configuredStoreId}
          contextToken={runId}
          onRetainSelections={(approvalIds) =>
            setSelectedApprovalIds(new Set(approvalIds))}
        />
      )}

      <Panel variant="flat" className="mt-4 overflow-hidden">
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
              <tr>
                <th className="w-[26%] px-4 py-3 font-medium">Produto</th>
                <th className="w-[14%] px-3 py-3 font-medium">Anúncio e frete</th>
                <th className="w-[10%] px-3 py-3 font-medium">Custo</th>
                <th className="w-[10%] px-3 py-3 font-medium">Venda</th>
                <th className="w-[11%] px-3 py-3 font-medium">Recebível ML</th>
                <th className="w-[10%] px-3 py-3 font-medium">Lucro líquido</th>
                <th className="w-[9%] px-3 py-3 font-medium">Mercado</th>
                <th className="w-[10%] px-3 py-3 text-right font-medium">Situação</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <DecisionDesktopRow
                  key={row.result.id}
                  row={row}
                  onSimulationApproval={(candidate) =>
                    setSimulationApprovals((current) =>
                      sameMlApprovalCandidate(
                        current[row.result.id],
                        candidate
                      )
                        ? current
                        : { ...current, [row.result.id]: candidate })}
                />
              ))}
            </tbody>
          </table>
        </div>

        <div className="divide-y lg:hidden" style={{ borderColor: "var(--line)" }}>
          {visibleRows.map((row) => (
            <DecisionMobileRow
              key={row.result.id}
              row={row}
              onSimulationApproval={(candidate) =>
                setSimulationApprovals((current) =>
                  sameMlApprovalCandidate(
                    current[row.result.id],
                    candidate
                  )
                    ? current
                    : { ...current, [row.result.id]: candidate })}
            />
          ))}
        </div>

        {!visibleRows.length && (
          <p className="px-4 py-10 text-center text-sm" style={{ color: "var(--muted)" }}>
            Nenhum produto encontrado neste filtro.
          </p>
        )}
      </Panel>
    </section>
  );
}

function DecisionDesktopRow({
  row,
  onSimulationApproval
}: {
  row: PricingDecisionRow;
  onSimulationApproval: (candidate: MlApprovalCandidate) => void;
}) {
  const [open, setOpen] = useState(false);
  const { result, decision } = row;
  return (
    <>
      <tr className="border-b align-top" style={{ borderColor: "var(--line)" }}>
        <td className="px-4 py-4"><ProductIdentity result={result} /></td>
        <td className="px-3 py-4"><ListingCell result={result} /></td>
        <td className="px-3 py-4 tabular-nums" style={{ color: "var(--ink)" }}>{money(result.cost)}</td>
        <td className="px-3 py-4 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(result.suggestedPrice)}</td>
        <td className="px-3 py-4 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(decision.netReceivable)}</td>
        <td className="px-3 py-4"><ProfitCell result={result} decision={decision} /></td>
        <td className="px-3 py-4"><MarketCell result={result} decision={decision} /></td>
        <td className="px-4 py-4 text-right">
          <div className="flex items-center justify-end gap-2">
            <Chip tone={decision.statusTone}>{decision.status}</Chip>
            <button type="button" className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-[color:var(--panel-inset)]" onClick={() => setOpen((value) => !value)} aria-label={`Detalhes de ${result.productName}`}>
              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          </div>
        </td>
      </tr>
      {open && <tr className="border-b" style={{ borderColor: "var(--line)" }}><td colSpan={8} className="p-0"><DecisionDetails row={row} onSimulationApproval={onSimulationApproval} /></td></tr>}
    </>
  );
}

function DecisionMobileRow({
  row,
  onSimulationApproval
}: {
  row: PricingDecisionRow;
  onSimulationApproval: (candidate: MlApprovalCandidate) => void;
}) {
  const [open, setOpen] = useState(false);
  const { result, decision } = row;
  return (
    <div className="p-4">
      <button type="button" className="flex w-full items-start gap-3 text-left" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <div className="min-w-0 flex-1"><ProductIdentity result={result} /></div>
        {open ? <ChevronDown className="mt-1 shrink-0" size={16} /> : <ChevronRight className="mt-1 shrink-0" size={16} />}
      </button>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Value label="Venda recomendada" value={money(result.suggestedPrice)} strong />
        <div className="text-right"><Chip tone={decision.statusTone}>{decision.status}</Chip></div>
        <Value label="Recebível ML" value={money(decision.netReceivable)} />
        <Value label="Lucro líquido" value={money(decision.profit)} tone={profitTone(decision.profit)} align="right" strong />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2"><ListingCell result={result} compact /></div>
      {open && <DecisionDetails row={row} onSimulationApproval={onSimulationApproval} />}
    </div>
  );
}

function DecisionDetails({
  row,
  onSimulationApproval
}: {
  row: PricingDecisionRow;
  onSimulationApproval: (candidate: MlApprovalCandidate) => void;
}) {
  const { result, decision } = row;
  const [simulatedPrice, setSimulatedPrice] = useState<number | null>(result.suggestedPrice);
  return (
    <div className="border-t px-4 py-4" style={{ borderColor: "var(--line)", background: "var(--panel-inset)" }}>
      {result.error ? (
        <p className="text-sm font-medium" style={{ color: "var(--danger)" }}>{result.error}</p>
      ) : (
        <>
          <ProductSimulator result={result} onApprovalCandidate={onSimulationApproval} onSimulatedPrice={setSimulatedPrice} />
          <MlCouponCalculator result={result} simulatedPrice={simulatedPrice} />
        </>
      )}
      <div className="border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span style={{ color: "var(--muted)" }}>Referência de mercado</span>
          <span className="tabular-nums font-medium" style={{ color: "var(--ink)" }}>{rangeLabel(result)}</span>
          <span style={{ color: "var(--muted)" }}>{decision.marketLabel}</span>
        </div>
        <PricingCompetitorReview productResultId={result.id} productName={result.productName} competitors={result.competitors} />
      </div>
    </div>
  );
}

export function ProductSimulator({
  result,
  onApprovalCandidate,
  onSimulatedPrice
}: {
  result: PricingDecisionResult;
  onApprovalCandidate?: (candidate: MlApprovalCandidate) => void;
  onSimulatedPrice?: (price: number | null) => void;
}) {
  const router = useRouter();
  type SimulatorScenario = {
    listingTypeId: string;
    suggestedPrice: number | null;
    netReceivable: number | null;
    netProfit: number | null;
    netMarginPercent: number | null;
    saleFeeAmount: number | null;
    percentageFee: number | null;
    fixedFeeAmount: number | null;
    shippingCostAmount: number | null;
    buyerFreeShipping: boolean;
    mandatoryFreeShipping: boolean;
    quoteSource: string | null;
    billableWeightG: number | null;
    shippingDiscountRate: number | null;
    shippingDiscountType: string | null;
    shippingPromotedAmount: number | null;
    quoteConfidence: string;
    missingContext: string | null;
  };
  const [price, setPrice] = useState(String(result.simulatedPrice || result.suggestedPrice || ""));
  const savedPrice = useRef(result.simulatedPrice ?? result.suggestedPrice);
  const [cost, setCost] = useState(String(result.cost ?? ""));
  const [costRevision, setCostRevision] = useState(0);
  const [freeShipping, setFreeShipping] = useState(result.buyerFreeShipping);
  const [selectedType, setSelectedType] = useState(result.listingTypeId || "gold_pro");
  const [quote, setQuote] = useState<{
    key: string | null;
    status: "ready" | "unavailable";
    error: string | null;
    scenarios: SimulatorScenario[];
  }>(() => {
    const initialScenarios = (result.scenarios || []).map((scenario) => ({
      listingTypeId: scenario.listingTypeId,
      suggestedPrice: scenario.suggestedPrice,
      netReceivable: scenario.netReceivable,
      netProfit: scenario.netProfit,
      netMarginPercent: scenario.netMarginPercent,
      saleFeeAmount: scenario.marketplaceFeeAmount,
      percentageFee: scenario.marketplaceFeePercent,
      fixedFeeAmount: scenario.fixedFeeAmount,
      shippingCostAmount: scenario.shippingCostAmount,
      buyerFreeShipping: scenario.buyerShippingStatus === "free",
      mandatoryFreeShipping: scenario.mandatoryFreeShipping === true,
      quoteSource: scenario.quoteSource || null,
      billableWeightG: scenario.billableWeightG ?? null,
      shippingDiscountRate: scenario.shippingDiscountRate ?? null,
      shippingDiscountType: scenario.shippingDiscountType || null,
      shippingPromotedAmount: scenario.shippingPromotedAmount ?? null,
      quoteConfidence: scenario.quoteConfidence,
      missingContext: scenario.missingContext
    }));
    return {
      key: result.suggestedPrice == null
        ? null
        : simulationQuoteKey(
          result.suggestedPrice,
          result.listingTypeId || "gold_pro",
          result.buyerFreeShipping
        ),
      status: "ready",
      error: null,
      scenarios: initialScenarios
    };
  });
  const requestId = useRef(0);
  // Aceita "78,87" (padrao BR) e "78.87": mesmo parser usado no custo/Shopee.
  const numericPrice = parseBrazilianNumber(price) ?? NaN;
  useEffect(() => {
    onSimulatedPrice?.(
      Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : null
    );
  }, [numericPrice, onSimulatedPrice]);
  const requestedKey = simulationQuoteKey(numericPrice, selectedType, freeShipping);
  const matchingQuotePresentation = simulationQuotePresentation({
    requestedKey,
    quoteKey: quote.key,
    status: quote.status,
    error: quote.error,
    scenarios: quote.scenarios
  });
  const quotePresentation = Number.isFinite(numericPrice) && numericPrice > 0
    ? matchingQuotePresentation
    : {
      status: "unavailable" as const,
      error: "Informe um preço de venda válido para atualizar a cotação.",
      scenarios: [] as SimulatorScenario[]
    };
  const scenarios = quotePresentation.scenarios;
  const requestedScenario = findScenario(scenarios, selectedType, freeShipping);
  const mandatory = scenarioRequiresFreeShipping(requestedScenario);
  const effectiveFreeShipping = mandatory || freeShipping;

  function invalidateApprovalCandidate() {
    onApprovalCandidate?.({ status: "updating" });
  }

  function selectListingType(listingTypeId: string) {
    invalidateApprovalCandidate();
    setSelectedType(listingTypeId);
    const storedScenario = findScenario(quote.scenarios, listingTypeId, effectiveFreeShipping);
    if (storedScenario?.suggestedPrice != null) setPrice(String(storedScenario.suggestedPrice));
  }

  useEffect(() => {
    const request = startSimulationRequest(requestId, numericPrice);
    if (!request.shouldRequest) return;
    const controller = new AbortController();
    const currentRequest = request.requestId;
    const requestKey = simulationQuoteKey(numericPrice, selectedType, effectiveFreeShipping);
    const cancelTimer = scheduleSimulationRequest(async () => {
      try {
        const response = await fetch(`/api/pricing/results/${result.id}/simulate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ price: numericPrice, buyerFreeShipping: effectiveFreeShipping }), signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (response.ok && data?.scenarios) {
          commitSimulationResponse(
            requestId,
            currentRequest,
            data.scenarios,
            (nextScenarios) => {
              setQuote({
                key: requestKey,
                status: "ready",
                error: null,
                scenarios: nextScenarios
              });
              setFreeShipping((current) =>
                officialBuyerFreeShippingChoice(current, nextScenarios, selectedType)
              );
            }
          );
        } else {
          commitSimulationFailure(
            requestId,
            currentRequest,
            requestKey,
            data?.error || "Falha ao atualizar a cotação oficial.",
            setQuote
          );
        }
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          commitSimulationFailure(
            requestId,
            currentRequest,
            requestKey,
            "Falha ao atualizar a cotação oficial.",
            setQuote
          );
        }
      }
    });
    return () => { cancelTimer(); controller.abort(); };
  }, [effectiveFreeShipping, numericPrice, result.id, selectedType, costRevision]);

  async function saveCost() {
    const parsed = parseBrazilianNumber(cost);
    if (parsed == null || parsed <= 0 || parsed === result.cost) return;
    try {
      const response = await fetch(`/api/pricing/results/${result.id}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost: parsed })
      });
      if (response.ok) {
        invalidateApprovalCandidate();
        setCostRevision((current) => current + 1);
        router.refresh();
      }
    } catch {
      // silencioso - o campo mantem o valor digitado, o usuario pode tentar de novo saindo do campo outra vez
    }
  }

  async function savePrice() {
    const parsed = parseBrazilianNumber(price);
    if (parsed == null || parsed <= 0 || parsed === savedPrice.current) return;
    try {
      const response = await fetch(`/api/pricing/results/${result.id}/simulated-price`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ price: parsed })
      });
      if (response.ok) savedPrice.current = parsed;
    } catch {
      // silencioso - igual ao custo: sair do campo de novo tenta outra vez
    }
  }

  const selectedScenario = selectSimulatorScenario(
    scenarios,
    selectedType,
    effectiveFreeShipping
  );
  const alternateType = selectedType === "gold_special" ? "gold_pro" : "gold_special";
  const alternateScenario = findScenario(scenarios, alternateType, effectiveFreeShipping);
  const selectedMetadata = selectedScenario
    ? scenarioMetadataPresentation(selectedScenario)
    : null;
  useEffect(() => {
    if (!onApprovalCandidate) return;
    if (quotePresentation.status !== "ready") {
      onApprovalCandidate({ status: quotePresentation.status });
      return;
    }
    const persistedScenario = result.scenarios?.find((scenario) =>
      scenario.id &&
      scenario.listingTypeId === selectedType &&
      scenario.buyerShippingStatus === (
        effectiveFreeShipping ? "free" : "paid_by_buyer"
      )
    );
    if (
      !persistedScenario?.id ||
      !selectedScenario ||
      selectedScenario.quoteConfidence !== "official" ||
      selectedScenario.suggestedPrice == null ||
      Math.round(selectedScenario.suggestedPrice * 100) !==
        Math.round(numericPrice * 100)
    ) {
      onApprovalCandidate({ status: "unavailable" });
      return;
    }
    const recommended =
      result.suggestedPrice != null &&
      Math.round(result.suggestedPrice * 100) ===
        Math.round(numericPrice * 100) &&
      result.listingTypeId === selectedType &&
      result.buyerFreeShipping === effectiveFreeShipping;
    onApprovalCandidate({
      status: "ready",
      source: recommended ? "recommended" : "simulated",
      approvedPriceCents: Math.round(numericPrice * 100),
      pricingListingScenarioId: persistedScenario.id
    });
  }, [
    effectiveFreeShipping,
    numericPrice,
    onApprovalCandidate,
    quotePresentation.status,
    result.buyerFreeShipping,
    result.listingTypeId,
    result.scenarios,
    result.suggestedPrice,
    selectedScenario,
    selectedType
  ]);

  return <div className="mb-5 border p-4" style={{ borderColor: "var(--line)" }}>
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold" style={{ color: "var(--ink)" }}>Simular anúncio</p><p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>Altere uma opção para recalcular este produto.</p></div><Chip tone="muted">SKU {result.sku || "sem SKU"}</Chip></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>Seu custo<Input aria-label="Seu custo" className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} onBlur={saveCost} /></label>
      <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>Preço de venda<Input aria-label="Preço de venda" className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={price} onChange={(event) => { invalidateApprovalCandidate(); setPrice(event.target.value); }} onBlur={savePrice} /></label>
      <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>Frete para comprador<select className="mt-1 h-9 w-full rounded-md border bg-transparent px-2 text-sm" style={{ borderColor: "var(--line)", color: "var(--ink)" }} value={mandatory ? "free" : freeShipping ? "free" : "paid"} disabled={mandatory} onChange={(event) => { invalidateApprovalCandidate(); setFreeShipping(event.target.value === "free"); }}><option value="paid">Pago pelo comprador</option><option value="free">Frete grátis</option></select><span className="mt-1 block text-xs" style={{ color: mandatory ? "var(--warn)" : "var(--muted)" }}>{mandatory ? "Frete grátis obrigatório na cotação oficial." : "A cotação oficial recalcula o custo para cada escolha."}</span></label>
    </div>
    <div className="mt-4"><p className="text-xs font-medium" style={{ color: "var(--muted)" }}>Tipo de anúncio</p><div className="mt-1 flex h-10 w-full max-w-sm rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}><button type="button" onClick={() => selectListingType("gold_special")} className="flex-1 rounded px-3 text-sm font-semibold" style={{ background: selectedType === "gold_special" ? "var(--ink)" : "transparent", color: selectedType === "gold_special" ? "var(--panel)" : "var(--muted)" }}>Clássico</button><button type="button" onClick={() => selectListingType("gold_pro")} className="flex-1 rounded px-3 text-sm font-semibold" style={{ background: selectedType === "gold_pro" ? "var(--ink)" : "transparent", color: selectedType === "gold_pro" ? "var(--panel)" : "var(--muted)" }}>Premium</button></div></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <ContextValue label="Reputação" value={sellerReputationLabel(result.sellerReputation)} />
      <ContextValue label="Imposto" value={percent(result.taxPercent ?? 0)} />
      <ContextValue label="Encargo extra %" value={percent(result.extraPercent ?? 0)} />
      <ContextValue label="Encargo extra R$" value={money(result.extraFixedFee ?? 0)} />
    </div>
    {quotePresentation.status === "updating" && <p className="mt-4 text-sm" style={{ color: "var(--muted)" }}>Atualizando comissão para este preço...</p>}
    {quotePresentation.status === "unavailable" && quotePresentation.error && <p className="mt-4 text-sm" style={{ color: "var(--warn)" }}>Cotação indisponível: {quotePresentation.error}</p>}
    {selectedScenario && selectedMetadata && <div className="mt-4 border p-4" style={{ borderColor: selectedScenario.quoteConfidence === "unavailable" ? "var(--warn)" : "var(--ok)" }}><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><Chip tone={listingTypePresentation(selectedScenario.listingTypeId).tone}>{listingTypePresentation(selectedScenario.listingTypeId).label}</Chip><span className="text-sm" style={{ color: "var(--muted)" }}>{effectiveFreeShipping ? "Frete grátis para o comprador" : "Frete pago pelo comprador"}</span></div><span className="text-xs" style={{ color: "var(--muted)" }}>{selectedMetadata.source}</span></div>{selectedScenario.netReceivable != null ? <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5"><Value label="Comissão ML" value={feeLabel(selectedScenario.saleFeeAmount, selectedScenario.percentageFee, selectedScenario.fixedFeeAmount)} /><Value label="Custo dos Envios ML" value={money(selectedScenario.shippingCostAmount)} /><Value label="Você recebe" value={money(selectedScenario.netReceivable)} strong /><Value label="Lucro líquido" value={selectedScenario.netProfit != null ? money(selectedScenario.netProfit) : "—"} tone={profitTone(selectedScenario.netProfit)} strong /><Value label="Margem" value={percent(selectedScenario.netMarginPercent)} tone={profitTone(selectedScenario.netProfit)} strong /></div> : <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>Cotação indisponível: {unavailableScenarioMessage(selectedScenario.missingContext)}</p>}<p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>Peso faturável: {selectedMetadata.weight} · Desconto de frete: {selectedMetadata.discount}</p></div>}
    {!selectedScenario && quotePresentation.status === "updating" && <p className="mt-4 text-sm" style={{ color: "var(--muted)" }}>Aguardando a cotação exata para anúncio e frete selecionados.</p>}
    {alternateScenario?.netProfit != null && <button type="button" className="mt-3 flex w-full items-center justify-between rounded-md border px-3 py-2 text-left" style={{ borderColor: "var(--line)" }} onClick={() => selectListingType(alternateScenario.listingTypeId)}><span className="text-sm" style={{ color: "var(--muted)" }}>Ver {listingTypePresentation(alternateScenario.listingTypeId).label}</span><span className="tabular-nums text-sm font-semibold" style={{ color: profitTone(alternateScenario.netProfit) }}>{money(alternateScenario.netProfit)} · {percent(alternateScenario.netMarginPercent)}</span></button>}
  </div>;
}

function ContextValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border px-3 py-2" style={{ borderColor: "var(--line)" }}>
      <p className="text-xs font-medium" style={{ color: "var(--muted)" }}>{label}</p>
      <p className="mt-1 text-sm font-semibold" style={{ color: "var(--ink)" }}>{value}</p>
    </div>
  );
}

function sellerReputationLabel(value: string | null | undefined) {
  if (value === "amarelo") return "Amarela";
  if (value === "vermelho") return "Vermelha";
  return "Verde / sem reputação";
}

function ScenarioComparison({ scenarios }: { scenarios: NonNullable<PricingDecisionResult["scenarios"]> }) {
  if (!scenarios.length) return null;
  return <div className="mb-5 grid gap-3 sm:grid-cols-2">
    {scenarios.map((scenario) => {
      const listing = listingTypePresentation(scenario.listingTypeId);
      const available = scenario.quoteConfidence === "official" && scenario.suggestedPrice != null;
      return <div key={`${scenario.listingTypeId}:${scenario.buyerShippingStatus}`} className="border p-3" style={{ borderColor: "var(--line)" }}>
        <div className="flex items-center justify-between gap-2"><Chip tone={listing.tone}>{listing.label}</Chip><span className="text-xs" style={{ color: "var(--muted)" }}>{scenario.buyerShippingStatus === "free" ? "Frete grátis" : "Frete pago pelo comprador"}</span></div>
        {available ? <div className="mt-3 grid grid-cols-3 gap-2"><Value label="Venda" value={money(scenario.suggestedPrice)} strong /><Value label="Lucro" value={money(scenario.netProfit)} tone={profitTone(scenario.netProfit)} strong /><Value label="Margem" value={percent(scenario.netMarginPercent)} align="right" /></div> : <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>Cotação incompleta: {unavailableScenarioMessage(scenario.missingContext)}.</p>}
      </div>;
    })}
  </div>;
}

function ProductIdentity({ result }: { result: PricingDecisionResult }) {
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0];
  return (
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
        <p className="line-clamp-2 font-semibold leading-snug" style={{ color: "var(--ink)" }}>{result.productName}</p>
        <p className="mt-1 truncate text-xs" style={{ color: "var(--muted)" }}>{result.sku ? `SKU ${result.sku}` : result.categoryName || result.categoryId || "Sem categoria"}</p>
      </div>
    </div>
  );
}

function MarketCell({ result, decision }: { result: PricingDecisionResult; decision: PricingDecision }) {
  return <div className="tabular-nums"><p style={{ color: "var(--ink)" }}>{result.competitorAverage != null ? money(result.competitorAverage) : "--"}</p><p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{decision.marketLabel}</p></div>;
}

function ListingCell({ result, compact = false }: { result: PricingDecisionResult; compact?: boolean }) {
  const listing = listingTypePresentation(result.listingTypeId);
  return <div className={compact ? "flex items-center gap-2" : "space-y-1"}>
    <Chip tone={listing.tone}>{listing.label}</Chip>
    <p className="text-xs" style={{ color: "var(--muted)" }}>Frete do comprador: {result.buyerFreeShipping ? "grátis" : "não grátis"}</p>
  </div>;
}

function ProfitCell({ result, decision }: { result: PricingDecisionResult; decision: PricingDecision }) {
  return <div className="tabular-nums"><p className="font-semibold" style={{ color: profitTone(decision.profit) }}>{money(decision.profit)}</p><p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{percent(result.desiredMarginPercent)} alvo</p></div>;
}

function Value({ label, value, tone, strong, align }: { label: string; value: string; tone?: string; strong?: boolean; align?: "right" }) {
  return <div className={align === "right" ? "text-right" : ""}><p className="text-[10px] uppercase tracking-wide" style={{ color: "var(--muted)" }}>{label}</p><p className={`mt-1 tabular-nums ${strong ? "font-semibold" : "font-medium"}`} style={{ color: tone || "var(--ink)" }}>{value}</p></div>;
}

function matchesFilter(decision: PricingDecision, filter: PricingFilter) {
  if (filter === "all") return true;
  if (filter === "ready") return decision.status === "Pronto";
  if (filter === "market") return decision.status === "Acima do mercado" || decision.status === "Prejuizo na mediana";
  if (filter === "missing-competitors") return decision.status === "Sem concorrente";
  return decision.status === "Erro" || decision.status === "Sem custo";
}

function percent(value: number | null) {
  return typeof value === "number" ? `${value.toFixed(0)}%` : "--";
}

export function formatCommissionPercent(value: number) {
  return `${value.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })}%`;
}

export function feeLabel(amount: number | null, percentValue?: number | null, fixedAmount?: number | null) {
  const parts = [money(amount)];
  if (typeof percentValue === "number" && percentValue > 0) {
    parts.push(formatCommissionPercent(percentValue));
  }
  if (typeof fixedAmount === "number" && fixedAmount > 0) parts.push(`+ ${money(fixedAmount)}`);
  return parts.join(" · ");
}

function quoteSourceLabel(source: string | null, confidence: string) {
  if (source === "official_api_cache") return "Cotação oficial em cache";
  if (source === "official_api" || confidence === "official") return "Cotação oficial ML";
  return "Cotação oficial indisponível";
}

export function scenarioMetadataPresentation(scenario: {
  quoteSource: string | null;
  quoteConfidence: string;
  mandatoryFreeShipping?: boolean;
  billableWeightG: number | null;
  shippingDiscountType: string | null;
  shippingDiscountRate: number | null;
  shippingPromotedAmount: number | null;
  netProfit?: number | null;
}) {
  return {
    source: quoteSourceLabel(scenario.quoteSource, scenario.quoteConfidence),
    weight: weightLabel(scenario.billableWeightG),
    discount: discountTypeLabel(
      scenario.shippingDiscountType,
      scenario.shippingDiscountRate,
      scenario.shippingPromotedAmount
    )
  };
}

export function unavailableScenarioMessage(missingContext: string | null) {
  return missingContext || "contexto oficial insuficiente para esta cotação";
}

function weightLabel(weightG: number | null) {
  if (weightG == null) return "não informado";
  return weightG >= 1000
    ? `${Number((weightG / 1000).toFixed(2))} kg`
    : `${Number(weightG.toFixed(0))} g`;
}

function discountTypeLabel(type: string | null, rate: number | null, promotedAmount: number | null) {
  const labels: Record<string, string> = {
    mandatory: "obrigatório",
    optional: "opcional",
    none: "sem desconto"
  };
  const details = [];
  if (rate != null) details.push(`${Number((rate * 100).toFixed(0))}%`);
  if (promotedAmount != null) details.push(money(promotedAmount));
  return [type ? labels[type] || type : "não informado", ...details].join(" · ");
}

function profitTone(profit: number | null) {
  return profit != null && profit <= 0 ? "var(--danger)" : "var(--ok)";
}

function rangeLabel(result: PricingDecisionResult) {
  if (result.competitorMin == null || result.competitorMax == null) return "--";
  return `${money(result.competitorMin)} - ${money(result.competitorMax)}`;
}
