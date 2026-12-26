import { persistedPresentation, toCents, percentToBps } from "@/lib/pricing-saved-presentation";
import { evaluateTikTokPrice, type TikTokScenario } from "@/lib/tiktok-pricing";
export { persistedPresentation, percentToBps };

export type TikTokApproval = {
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

export type Presentation = {
  priceCents: number;
  totalFeeCents: number;
  netReceivableCents: number;
  profitCents: number | null;
  marginBps: number | null;
  scenario: TikTokScenario | null;
};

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

export function affiliateFeeCentsFor(priceCents: number, affiliateBps: number) {
  return Math.round(priceCents * affiliateBps / 10_000);
}

export function affiliateNetReceivableCents(
  presentation: Presentation,
  affiliateBps: number
) {
  return presentation.netReceivableCents -
    affiliateFeeCentsFor(presentation.priceCents, affiliateBps);
}

export function affiliateProfitCentsFor(presentation: Presentation, affiliateBps: number): number | null {
  if (presentation.profitCents == null) return null;
  return presentation.profitCents -
    affiliateFeeCentsFor(presentation.priceCents, affiliateBps);
}

export function affiliateMarginBps(presentation: Presentation, affiliateBps: number): number | null {
  const profitCents = affiliateProfitCentsFor(presentation, affiliateBps);
  if (profitCents == null) return null;
  return Math.round(profitCents * 10_000 / presentation.priceCents);
}

export function approvalsFromResults(
  results: TikTokPricingTableResult[]
): Record<string, TikTokApproval> {
  return Object.fromEntries(results.flatMap((result) => {
    const approval = result.productReview?.marketplacePriceApprovals[0];
    return approval ? [[result.id, approval]] : [];
  }));
}

export function approvalSituation({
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
