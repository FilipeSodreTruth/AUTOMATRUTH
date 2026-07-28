"use client";

import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import {
  ProductSimulator,
  type MarketplaceApproval,
  type MlApprovalCandidate
} from "@/components/PricingDecisionTable";
import {
  PricingCompetitorSetPanel,
  type PricingCompetitorSetData
} from "@/components/PricingCompetitorSetPanel";
import { MlCategoryConfirmation } from "@/components/pricing/MlCategoryConfirmation";
import { MlMarketPosition } from "@/components/pricing/MlMarketPosition";
import type { PricingWorkspaceResult } from "@/components/pricing/PricingWorkspace";
import { Button } from "@/components/ui";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { money } from "@/lib/utils";

export type MlPricingReviewPanelProps = {
  result: PricingWorkspaceResult;
  competitorSet: PricingCompetitorSetData;
  approval?: MarketplaceApproval;
  approvalCandidate: MlApprovalCandidate | null;
  approvalSelected: boolean;
  approvalAction?: "approve" | "revoke";
  approvalError?: string;
  hasPrevious: boolean;
  hasNext: boolean;
  onResultUpdated(next: PricingWorkspaceResult): void;
  onCompetitorSetChange(next: PricingCompetitorSetData): void;
  onApprovalCandidate(candidate: MlApprovalCandidate): void;
  onToggleApprovalSelection(): void;
  onPrevious(): void;
  onNext(): void;
  onApprove(): void;
  onRevoke(): void;
};

export function MlPricingReviewPanel({
  result,
  competitorSet,
  approval,
  approvalCandidate,
  approvalSelected,
  approvalAction,
  approvalError,
  hasPrevious,
  hasNext,
  onResultUpdated,
  onCompetitorSetChange,
  onApprovalCandidate,
  onToggleApprovalSelection,
  onPrevious,
  onNext,
  onApprove,
  onRevoke
}: MlPricingReviewPanelProps) {
  const [simulatedPrice, setSimulatedPrice] = useState<number | null>(
    result.suggestedPrice
  );
  const [competitorsOpen, setCompetitorsOpen] = useState(false);
  const [candidateContext, setCandidateContext] = useState<string | null>(null);
  const approved = approval?.status === "approved";
  const approvalEligible = isConfirmedMlPricingCategory(result.categoryStatus);
  const currentCandidateContext = `${result.id}:${result.categoryRevision}`;
  const currentCandidate = candidateContext === currentCandidateContext
    ? approvalCandidate
    : null;
  const canApprove =
    approvalEligible &&
    currentCandidate?.status === "ready" &&
    !approvalAction;

  useEffect(() => {
    setSimulatedPrice(result.suggestedPrice);
    setCompetitorsOpen(false);
  }, [result.id, result.suggestedPrice]);

  const handleApprovalCandidate = useCallback((
    candidate: MlApprovalCandidate
  ) => {
    setCandidateContext(currentCandidateContext);
    onApprovalCandidate(candidate);
  }, [currentCandidateContext, onApprovalCandidate]);

  return (
    <div aria-label={`Revisão de ${result.productName}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold" style={{ color: "var(--ink)" }}>
            {result.productName}
          </h3>
          <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
            {result.sku ? `SKU ${result.sku}` : "Sem SKU"}
            {" · "}
            {result.variationCount === 1
              ? "1 variação"
              : `${result.variationCount} variações`}
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-4">
        <MlCategoryConfirmation
          result={result}
          busy={Boolean(approvalAction)}
          onUpdated={onResultUpdated}
        />
        <MlMarketPosition
          simulatedPrice={simulatedPrice}
          competitorSet={competitorSet}
          onReview={() => setCompetitorsOpen(true)}
        />
        <ProductSimulator
          key={`${result.id}:${result.categoryRevision}`}
          result={result}
          onApprovalCandidate={handleApprovalCandidate}
          onSimulatedPrice={setSimulatedPrice}
        />
      </div>

      <div
        className="flex flex-wrap items-center gap-3 border-t pt-4"
        style={{ borderColor: "var(--line)" }}
      >
        <input
          type="checkbox"
          aria-label={`Selecionar aprovação de ${result.productName}`}
          checked={Boolean(approved && approvalSelected)}
          disabled={!approved}
          onChange={onToggleApprovalSelection}
        />
        <div className="min-w-48 flex-1">
          <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>
            {approved
              ? `Preço aprovado: ${money(approval.approvedPriceCents / 100)}`
              : approvalEligible
                ? "Aguardando aprovação"
                : "Confirme a categoria para aprovar"}
          </p>
          {approvalError && (
            <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">
              {approvalError}
            </p>
          )}
        </div>
        <Button
          variant="secondary"
          className="h-9 px-3"
          disabled={!hasPrevious}
          onClick={onPrevious}
        >
          Anterior
        </Button>
        <Button
          variant="secondary"
          className="h-9 px-3"
          disabled={!hasNext}
          onClick={onNext}
        >
          Próximo
        </Button>
        {approved ? (
          <Button
            variant="secondary"
            className="h-9 px-3"
            disabled={Boolean(approvalAction)}
            onClick={onRevoke}
          >
            {approvalAction === "revoke" && <Loader2 size={15} className="animate-spin" />}
            {approvalAction === "revoke" ? "Retirando..." : "Retirar aprovação"}
          </Button>
        ) : (
          <Button
            className="h-9 px-3"
            disabled={!canApprove}
            onClick={onApprove}
          >
            {approvalAction === "approve" && <Loader2 size={15} className="animate-spin" />}
            {approvalAction === "approve"
              ? "Aprovando..."
              : currentCandidate?.status === "ready" &&
                  currentCandidate.source === "simulated"
                ? "Aprovar preço simulado"
                : "Aprovar preço"}
          </Button>
        )}
      </div>

      {competitorsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "var(--overlay)" }}
          role="dialog"
          aria-modal="true"
          aria-label={`Concorrentes de ${result.productName}`}
        >
          <div
            className="max-h-[90vh] w-full max-w-5xl overflow-auto rounded-card border"
            style={{ borderColor: "var(--line)", background: "var(--panel)" }}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b px-4 py-3" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
              <h4 className="font-semibold" style={{ color: "var(--ink)" }}>
                Concorrentes de {result.productName}
              </h4>
              <button
                type="button"
                aria-label="Fechar concorrentes"
                className="focus-ring rounded-full p-2"
                onClick={() => setCompetitorsOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <PricingCompetitorSetPanel
              key={competitorSet.rootProductId}
              productId={competitorSet.rootProductId}
              productName={competitorSet.rootProductName}
              initialSet={competitorSet}
              onSetChange={onCompetitorSetChange}
              presentation="dialog"
            />
          </div>
        </div>
      )}
    </div>
  );
}
