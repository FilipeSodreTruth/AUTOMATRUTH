// O cálculo salvo inclui taxas específicas do canal em rawMarketplaceFee.
// Os cartões e a comparação devem usar o mesmo valor, inclusive para rodadas antigas.
type SavedPrice = {
  suggestedPrice: number | null;
  cost: number | null;
  rawMarketplaceFee: string | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent: number | null;
  extraPercent: number | null;
  extraFixedFee: number | null;
};

export function persistedPresentation(
  result: SavedPrice,
  costCentsOverride?: number | null
) {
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

export function toCents(value: number | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function percentToBps(value: number | null): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100);
}

function roundedPercentAmount(priceCents: number, percent: number | null) {
  return Math.round(priceCents * percentToBps(percent) / 10_000);
}
