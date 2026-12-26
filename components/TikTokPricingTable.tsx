import { evaluateTikTokPrice, type TikTokScenario } from "@/lib/tiktok-pricing";

export type TikTokApproval = {
  id: string;
  status: string;
  approvedPriceCents: number;
};

export type TikTokPricingTableResult = {
  priceRequest?: import("@/lib/pricing-cards").CardPriceRequest;
  id: string;
  productReviewId: string | null;
  productName: string;
  sku: string | null;
  cost: number | null;
  suggestedPrice: number | null;
  desiredMarginPercent?: number | null;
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
  costCents: number | null;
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
        costCents,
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
    costCents,
    priceCents,
    totalFeeCents,
    netReceivableCents,
    profitCents,
    marginBps: profitCents != null ? Math.round(profitCents * 10_000 / priceCents) : null,
    scenario: null
  };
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

// Exportado porque TikTokPricingPanel precisa converter o percentual de
// comissao de afiliado (campo so dessa aba, simulacao ao vivo) pra bps antes
// de chamar as funcoes affiliate*BpsFor - unica diferenca do padrao Shopee,
// que nao tem essa conversao no painel (nao existe comissao de afiliado la).
export function percentToBps(value: number | null): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100);
}

function roundedPercentAmount(priceCents: number, percent: number | null) {
  return Math.round(priceCents * percentToBps(percent) / 10_000);
}
