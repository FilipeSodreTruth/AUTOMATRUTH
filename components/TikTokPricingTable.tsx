"use client";

import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ImageOff, Loader2 } from "lucide-react";
import { Button, Input } from "@/components/ui";
import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import { fromJsonString } from "@/lib/json";
import { evaluateTikTokPrice, type TikTokScenario } from "@/lib/tiktok-pricing";
import { money } from "@/lib/utils";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";

type TikTokApproval = {
  id: string;
  status: string;
  approvedPriceCents: number;
};

export type TikTokPricingTableResult = {
  id: string;
  productReviewId: string | null;
  productName: string;
  sku: string | null;
  cost: number | null;
  suggestedPrice: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent: number | null;
  extraPercent: number | null;
  extraFixedFee: number | null;
  rawMarketplaceFee: string | null;
  productReview: {
    blingProductId: string | null;
    ownImages?: string | null;
    marketplacePriceApprovals: TikTokApproval[];
  } | null;
};

type TikTokPricingTableProps = {
  projectId: string;
  runId: string;
  configuredStoreId?: string | null;
  results: TikTokPricingTableResult[];
};

export type Presentation = {
  priceCents: number;
  totalFeeCents: number;
  netReceivableCents: number;
  profitCents: number | null;
  marginBps: number | null;
  scenario: TikTokScenario | null;
};

type ApprovalAction = "approve" | "revoke";
type ActiveOperation = {
  token: number;
  controller: AbortController;
};

export function TikTokPricingTable({
  projectId,
  runId,
  configuredStoreId,
  results
}: TikTokPricingTableProps) {
  const router = useRouter();
  const contextKey = `${projectId}:${runId}`;
  const contextRef = useRef(contextKey);
  contextRef.current = contextKey;
  const operationsRef = useRef(new Map<string, ActiveOperation>());
  const operationTokenRef = useRef(0);
  const lastResetContextKeyRef = useRef<string | null>(null);
  const [editedPrices, setEditedPrices] = useState<Record<string, string>>({});
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<Record<string, TikTokApproval>>(
    () => approvalsFromResults(results)
  );
  const selectionStorageKey = `automatruth:selecao:precificacao-tiktok:${contextKey}`;
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(selectionStorageKey))
  );
  const range = useShiftClickRange<string>();

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedApprovalIds]);
  }, [selectionStorageKey, selectedApprovalIds]);
  const [actions, setActions] = useState<Record<string, ApprovalAction>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [affiliatePercent, setAffiliatePercent] = useState("0");
  const affiliateBps = percentToBps(parsePercentValue(affiliatePercent));

  useEffect(() => {
    const previousContextKey = lastResetContextKeyRef.current;
    lastResetContextKeyRef.current = contextKey;
    if (previousContextKey === null || previousContextKey === contextKey) {
      return; // primeira montagem, ou StrictMode rodando o efeito 2x em dev
               // sem troca real de contexto - nao reseta, a selecao ja foi
               // corretamente inicializada (do sessionStorage ou vazia) pelo
               // useState lazy initializer. So reseta quando o contexto
               // REALMENTE mudou (navegou pra outro projeto/rodada).
    }
    for (const operation of operationsRef.current.values()) {
      operation.controller.abort();
    }
    operationsRef.current.clear();
    setEditedPrices({});
    setEditedCosts({});
    setSelectedApprovalIds(new Set());
    setActions({});
    setErrors({});
  }, [contextKey]);

  useEffect(() => {
    for (const operation of operationsRef.current.values()) {
      operation.controller.abort();
    }
    operationsRef.current.clear();
    const nextApprovals = approvalsFromResults(results);
    setEditedPrices({});
    setEditedCosts({});
    setApprovals(nextApprovals);
    setActions({});
    setErrors({});
    setSelectedApprovalIds((current) => new Set(
      [...current].filter((approvalId) =>
        Object.values(nextApprovals).some((approval) =>
          approval.id === approvalId && approval.status === "approved"
        ))
    ));
  }, [results]);

  async function approve(result: TikTokPricingTableResult) {
    const presentation = presentationFor(
      result,
      editedPrices[result.id],
      editedCosts[result.id]
    );
    if (!presentation) return;
    await runApprovalAction(result.id, "approve", async (signal) => {
      const response = await fetch("/api/pricing/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pricingProductResultId: result.id,
          approvedPriceCents: presentation.priceCents,
          pricingListingScenarioId: null
        }),
        signal
      });
      const data = await response.json();
      if (
        !response.ok ||
        !data.ok ||
        !data.approval ||
        data.approval.status !== "approved"
      ) {
        throw new Error(data.error || "Não foi possível aprovar o preço.");
      }
      if (signal.aborted) return;
      setApprovals((current) => ({
        ...current,
        [result.id]: {
          id: data.approval.id,
          status: "approved",
          approvedPriceCents: data.approval.approvedPriceCents
        }
      }));
      router.refresh();
    });
  }

  async function saveCost(resultId: string) {
    const raw = editedCosts[resultId];
    if (raw === undefined) return;
    const cents = parseMoneyCents(raw);
    if (cents == null || cents <= 0) return;
    try {
      const response = await fetch(`/api/pricing/results/${resultId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost: cents / 100 })
      });
      if (response.ok) router.refresh();
    } catch {
      // silencioso - o campo mantem o valor digitado, o usuario pode tentar de novo saindo do campo outra vez
    }
  }

  async function revoke(resultId: string, approval: TikTokApproval) {
    await runApprovalAction(resultId, "revoke", async (signal) => {
      const response = await fetch(
        `/api/pricing/approvals/${approval.id}`,
        { method: "DELETE", signal }
      );
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Não foi possível retirar a aprovação.");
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
    if (operationsRef.current.has(resultId)) return;
    const operationContext = contextKey;
    const controller = new AbortController();
    const token = ++operationTokenRef.current;
    operationsRef.current.set(resultId, { token, controller });
    setActions((current) => ({ ...current, [resultId]: action }));
    setErrors((current) => ({ ...current, [resultId]: "" }));
    try {
      await request(controller.signal);
    } catch (error) {
      if (
        !controller.signal.aborted &&
        contextRef.current === operationContext &&
        operationsRef.current.get(resultId)?.token === token
      ) {
        setErrors((current) => ({
          ...current,
          [resultId]: error instanceof Error
            ? error.message
            : "Não foi possível atualizar a aprovação."
        }));
      }
    } finally {
      const currentOperation = operationsRef.current.get(resultId);
      if (
        contextRef.current === operationContext &&
        currentOperation?.token === token
      ) {
        operationsRef.current.delete(resultId);
        setActions((current) => {
          const next = { ...current };
          delete next[resultId];
          return next;
        });
      }
    }
  }

  function toggleSelection(approval: TikTokApproval) {
    if (approval.status !== "approved") return;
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
    <section className="mt-7" aria-labelledby="tiktok-pricing-results-title">
      <div className="mb-3">
        <h2
          id="tiktok-pricing-results-title"
          className="text-lg font-semibold"
          style={{ color: "var(--ink)" }}
        >
          Preços TikTok Shop
        </h2>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Simule o preço por produto-pai e aprove somente após revisar o retorno.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Comissão de afiliado %
            <Input
              className="mt-1 h-9 w-28 tabular-nums"
              aria-label="Comissão de afiliado %"
              value={affiliatePercent}
              onChange={(event) => setAffiliatePercent(event.target.value)}
              inputMode="decimal"
            />
          </label>
          <p className="max-w-sm text-xs" style={{ color: "var(--muted)" }}>
            Simulação ao vivo — mostra quanto sobra e qual margem fica se a
            venda vier de um afiliado que cobra essa comissão. Não afeta o
            preço gerado nem é salvo.
          </p>
        </div>
      </div>

      <div
        className="overflow-x-auto rounded-card border"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <table className="w-full min-w-[1240px] text-left text-sm">
          <thead style={{ background: "var(--panel-inset)" }}>
            <tr>
              <Header className="w-12">Selecionar</Header>
              <Header>Produto / SKU</Header>
              <Header>Custo</Header>
              <Header>Preço recomendado</Header>
              <Header>Taxas</Header>
              <Header>Você recebe</Header>
              <Header>Lucro</Header>
              <Header>Margem</Header>
              <Header>Você recebe (afiliado)</Header>
              <Header>Lucro (afiliado)</Header>
              <Header>Margem (afiliado)</Header>
              <Header>Situação</Header>
              <Header>Ação</Header>
            </tr>
          </thead>
          <tbody>
            {results.map((result, index) => (
              <TikTokRow
                key={result.id}
                result={result}
                zebra={index % 2 === 1}
                editedPrice={editedPrices[result.id]}
                editedCost={editedCosts[result.id]}
                approval={approvals[result.id]}
                selectedApprovalIds={selectedApprovalIds}
                affiliateBps={affiliateBps}
                action={actions[result.id]}
                error={errors[result.id]}
                onEdit={(value) => {
                  setEditedPrices((current) => ({
                    ...current,
                    [result.id]: value
                  }));
                  setErrors((current) => ({ ...current, [result.id]: "" }));
                }}
                onEditCost={(value) => {
                  setEditedCosts((current) => ({
                    ...current,
                    [result.id]: value
                  }));
                }}
                onCommitCost={() => void saveCost(result.id)}
                onApprove={() => void approve(result)}
                onRevoke={(approval) => void revoke(result.id, approval)}
                onCheckboxClick={range.onCheckboxClick}
                onToggleSelection={toggleSelection}
              />
            ))}
          </tbody>
        </table>
      </div>
      <BlingPricePublisher
        projectId={projectId}
        marketplace="tiktok"
        selections={publisherSelections}
        configuredStoreId={configuredStoreId}
        contextToken={runId}
        onRetainSelections={(approvalIds) =>
          setSelectedApprovalIds(new Set(approvalIds))}
      />
    </section>
  );
}

function TikTokRow({
  result,
  editedPrice,
  editedCost,
  approval,
  selectedApprovalIds,
  affiliateBps,
  zebra,
  action,
  error,
  onEdit,
  onEditCost,
  onCommitCost,
  onApprove,
  onRevoke,
  onCheckboxClick,
  onToggleSelection
}: {
  result: TikTokPricingTableResult;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: TikTokApproval | undefined;
  selectedApprovalIds: Set<string>;
  affiliateBps: number;
  zebra: boolean;
  action: ApprovalAction | undefined;
  error: string | undefined;
  onEdit: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: (approval: TikTokApproval) => void;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggleSelection: (approval: TikTokApproval) => void;
}) {
  const presentation = useMemo(
    () => presentationFor(result, editedPrice, editedCost),
    [editedPrice, editedCost, result]
  );
  const approved = approval?.status === "approved";
  const selectable = approved;
  const selected = selectable && selectedApprovalIds.has(approval.id);
  const situation = approvalSituation({
    approval,
    selected,
    linked: Boolean(result.productReview?.blingProductId)
  });
  const initialPrice = result.suggestedPrice == null
    ? ""
    : formatDecimal(result.suggestedPrice);
  const initialCost = result.cost == null ? "" : formatDecimal(result.cost);
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0];

  return (
    <tr
      className="border-t align-top"
      style={{
        borderColor: "var(--line)",
        background: zebra ? "var(--panel-inset)" : "transparent"
      }}
    >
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
              Produto-pai · {result.sku || "Sem SKU"}
            </p>
          </div>
        </div>
      </Cell>
      <Cell>
        <Input
          className="h-9 w-28 tabular-nums"
          aria-label={`Custo de ${result.productName}`}
          value={editedCost ?? initialCost}
          onChange={(event) => onEditCost(event.target.value)}
          onBlur={onCommitCost}
          inputMode="decimal"
          disabled={Boolean(action)}
        />
      </Cell>
      <Cell>
        <Input
          className="h-9 w-32 tabular-nums"
          aria-label={`Preço de ${result.productName}`}
          value={editedPrice ?? initialPrice}
          onChange={(event) => onEdit(event.target.value)}
          inputMode="decimal"
          disabled={Boolean(action)}
        />
      </Cell>
      <Cell>
        {presentation ? moneyFromCents(presentation.totalFeeCents) : "Preço inválido"}
      </Cell>
      <Cell>
        {presentation ? moneyFromCents(presentation.netReceivableCents) : "—"}
      </Cell>
      <Cell>
        {presentation?.profitCents != null ? moneyFromCents(presentation.profitCents) : "—"}
      </Cell>
      <Cell>
        {presentation?.marginBps != null ? percentFromBps(presentation.marginBps) : "—"}
      </Cell>
      <Cell>
        {presentation
          ? moneyFromCents(affiliateNetReceivableCents(presentation, affiliateBps))
          : "—"}
      </Cell>
      <Cell>
        {(() => {
          const affiliateProfit = presentation
            ? affiliateProfitCentsFor(presentation, affiliateBps)
            : null;
          return affiliateProfit != null ? moneyFromCents(affiliateProfit) : "—";
        })()}
      </Cell>
      <Cell>
        {(() => {
          const affiliateMargin = presentation
            ? affiliateMarginBps(presentation, affiliateBps)
            : null;
          return affiliateMargin != null ? percentFromBps(affiliateMargin) : "—";
        })()}
      </Cell>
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
        {approved ? (
          <Button
            variant="secondary"
            className="h-9 whitespace-nowrap px-3"
            disabled={Boolean(action)}
            onClick={() => onRevoke(approval)}
          >
            {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
            {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
          </Button>
        ) : (
          <Button
            className="h-9 whitespace-nowrap px-3"
            disabled={!presentation || Boolean(action)}
            onClick={onApprove}
          >
            {action === "approve" && <Loader2 size={15} className="animate-spin" />}
            {action === "approve" ? "Aprovando..." : "Aprovar preço"}
          </Button>
        )}
      </Cell>
    </tr>
  );
}

export function presentationFor(
  result: TikTokPricingTableResult,
  editedPrice: string | undefined,
  editedCost: string | undefined
): Presentation | null {
  const costCents = editedCost !== undefined
    ? parseMoneyCents(editedCost)
    : toCents(result.cost);
  if (editedPrice !== undefined) {
    const priceCents = parseMoneyCents(editedPrice);
    if (priceCents == null || priceCents <= 0) return null;
    try {
      // costCents so e obrigatorio pro motor calcular fees/net-receivable -
      // esses NAO dependem do valor de custo em si (so lucro/margem dependem).
      // Quando falta custo, passa 0 so pro motor rodar e depois sobrescreve
      // lucro/margem pra null - nunca usa esse 0 como custo real.
      const scenario = evaluateTikTokPrice({
        priceCents,
        costCents: costCents ?? 0,
        taxBps: percentToBps(result.taxPercent),
        extraPercentBps: percentToBps(result.extraPercent),
        extraFixedCents: toCents(result.extraFixedFee) ?? 0
      });
      return {
        priceCents,
        totalFeeCents: scenario.totalDeductionsCents,
        netReceivableCents: scenario.netReceivableCents,
        profitCents: costCents != null ? scenario.profitCents : null,
        marginBps: costCents != null ? scenario.marginBps : null,
        scenario
      };
    } catch {
      return null;
    }
  }
  return persistedPresentation(result, costCents);
}

export function persistedPresentation(
  result: TikTokPricingTableResult,
  costCentsOverride?: number | null
): Presentation | null {
  const priceCents = toCents(result.suggestedPrice);
  const costCents = costCentsOverride !== undefined ? costCentsOverride : toCents(result.cost);
  if (priceCents == null || priceCents <= 0) return null;
  const feeBreakdown = parseFeeBreakdown(result.rawMarketplaceFee);
  const marketplaceFeeCents = feeBreakdown?.totalFeeCents ??
    (toCents(result.marketplaceFeeAmount) ?? 0) +
      (toCents(result.fixedFeeAmount) ?? 0);
  const totalFeeCents =
    marketplaceFeeCents +
    roundedPercentAmount(priceCents, result.taxPercent) +
    roundedPercentAmount(priceCents, result.extraPercent) +
    (toCents(result.extraFixedFee) ?? 0) +
    (toCents(result.shippingCostAmount) ?? 0);
  const netReceivableCents = priceCents - totalFeeCents;
  const profitCents = costCents != null ? netReceivableCents - costCents : null;
  return {
    priceCents,
    totalFeeCents,
    netReceivableCents,
    profitCents,
    marginBps: profitCents != null ? Math.round(profitCents * 10_000 / priceCents) : null,
    scenario: null
  };
}

function affiliateFeeCentsFor(priceCents: number, affiliateBps: number) {
  return Math.round(priceCents * affiliateBps / 10_000);
}

function affiliateNetReceivableCents(
  presentation: Presentation,
  affiliateBps: number
) {
  return presentation.netReceivableCents -
    affiliateFeeCentsFor(presentation.priceCents, affiliateBps);
}

function affiliateProfitCentsFor(presentation: Presentation, affiliateBps: number): number | null {
  if (presentation.profitCents == null) return null;
  return presentation.profitCents -
    affiliateFeeCentsFor(presentation.priceCents, affiliateBps);
}

function affiliateMarginBps(presentation: Presentation, affiliateBps: number): number | null {
  const profitCents = affiliateProfitCentsFor(presentation, affiliateBps);
  if (profitCents == null) return null;
  return Math.round(profitCents * 10_000 / presentation.priceCents);
}

function approvalsFromResults(
  results: TikTokPricingTableResult[]
): Record<string, TikTokApproval> {
  return Object.fromEntries(results.flatMap((result) => {
    const approval = result.productReview?.marketplacePriceApprovals[0];
    return approval ? [[result.id, approval]] : [];
  }));
}

function approvalSituation({
  approval,
  selected,
  linked
}: {
  approval: TikTokApproval | undefined;
  selected: boolean;
  linked: boolean;
}) {
  if (approval?.status === "stale") {
    return {
      label: "Aprovação desatualizada",
      color: "var(--danger)"
    };
  }
  if (!approval || approval.status !== "approved") {
    return {
      label: "Aguardando aprovação",
      color: "var(--muted)"
    };
  }
  if (!linked) {
    return {
      label: "Não vinculado no Bling",
      color: "var(--warn)"
    };
  }
  if (selected) {
    return {
      label: "Pronto para enviar",
      color: "var(--ok)"
    };
  }
  return { label: "Aprovado", color: "var(--ok)" };
}

function parseFeeBreakdown(
  value: string | null
): { totalFeeCents: number } | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return Number.isSafeInteger(parsed.totalFeeCents) &&
      (parsed.totalFeeCents as number) >= 0
      ? { totalFeeCents: parsed.totalFeeCents as number }
      : null;
  } catch {
    return null;
  }
}

function parseMoneyCents(value: string): number | null {
  const compact = value.trim().replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  if (!compact) return null;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  const cents = Math.round(parsed * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function toCents(value: number | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function parsePercentValue(value: string): number {
  const compact = value.trim().replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  if (!compact) return 0;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function percentToBps(value: number | null): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100);
}

function roundedPercentAmount(priceCents: number, percent: number | null) {
  return Math.round(priceCents * percentToBps(percent) / 10_000);
}

function formatDecimal(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function moneyFromCents(value: number) {
  return money(value / 100);
}

function percentFromBps(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value / 10_000);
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
    <td className="px-3 py-4 tabular-nums" style={{ color: "var(--ink)" }}>
      {children}
    </td>
  );
}
