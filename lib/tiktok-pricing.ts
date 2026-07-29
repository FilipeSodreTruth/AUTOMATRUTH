export const TIKTOK_POLICY_VERSION = "tiktok-br-2026-07";
const BASIS_POINTS_SCALE = 10_000;
const MAX_MARKETPLACE_PRICE_CENTS = 100_000_000;

// Vigente desde 15/07/2026 (Seller Center TikTok Shop BR, "Tarifa de
// Comissao da Plataforma"): abaixo de R$50 a comissao e mais alta (10%+R$4),
// a partir de R$50 cai pra 6%+R$6. Sem variacao por categoria confirmada.
const COMMISSION_THRESHOLD_CENTS = 5_000;
const LOW_PRICE_PERCENT_BPS = 1_000;
const LOW_PRICE_FIXED_FEE_CENTS = 400;
const HIGH_PRICE_PERCENT_BPS = 600;
const HIGH_PRICE_FIXED_FEE_CENTS = 600;

// Taxa de servico de envio (Programa de Frete Gratis, adesao automatica
// pra vendedor novo): 6% sobre o preco do item, teto de R$50/item. Decisao
// de produto: sempre aplicada (ver Global Constraints do plano).
const SHIPPING_SERVICE_FEE_BPS = 600;
const SHIPPING_SERVICE_FEE_CAP_CENTS = 5_000;

export type TikTokFeeInput = { priceCents: number };

export type TikTokFeeBreakdown = {
  percentBps: number;
  percentFeeCents: number;
  fixedFeeCents: number;
  totalFeeCents: number;
};

export type TikTokScenarioInput = {
  priceCents: number;
  costCents: number;
  taxBps?: number;
  extraPercentBps?: number;
  extraFixedCents?: number;
};

export type TikTokTargetInput = Omit<TikTokScenarioInput, "priceCents"> & {
  desiredMarginBps: number;
  minimumPriceCents?: number;
};

export type TikTokScenario = {
  priceCents: number;
  costCents: number;
  fees: TikTokFeeBreakdown;
  shippingServiceFeeCents: number;
  taxCents: number;
  extraPercentCents: number;
  extraFixedCents: number;
  totalDeductionsCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
  policyVersion: typeof TIKTOK_POLICY_VERSION;
};

const SEARCH_BANDS = [
  { minimum: 1, maximum: COMMISSION_THRESHOLD_CENTS - 1 },
  { minimum: COMMISSION_THRESHOLD_CENTS, maximum: MAX_MARKETPLACE_PRICE_CENTS }
] as const;

export function calculateTikTokFees(input: TikTokFeeInput): TikTokFeeBreakdown {
  assertPositivePrice(input.priceCents);
  const percentBps = input.priceCents < COMMISSION_THRESHOLD_CENTS
    ? LOW_PRICE_PERCENT_BPS
    : HIGH_PRICE_PERCENT_BPS;
  const fixedFeeCents = input.priceCents < COMMISSION_THRESHOLD_CENTS
    ? LOW_PRICE_FIXED_FEE_CENTS
    : HIGH_PRICE_FIXED_FEE_CENTS;
  const percentFeeCents = roundBasisPointsAmount(input.priceCents, percentBps);

  return {
    percentBps,
    percentFeeCents,
    fixedFeeCents,
    totalFeeCents: percentFeeCents + fixedFeeCents
  };
}

function calculateShippingServiceFeeCents(priceCents: number): number {
  const raw = roundBasisPointsAmount(priceCents, SHIPPING_SERVICE_FEE_BPS);
  return Math.min(raw, SHIPPING_SERVICE_FEE_CAP_CENTS);
}

export function evaluateTikTokPrice(input: TikTokScenarioInput): TikTokScenario {
  validateScenarioInput(input);

  const taxBps = input.taxBps ?? 0;
  const extraPercentBps = input.extraPercentBps ?? 0;
  const extraFixedCents = input.extraFixedCents ?? 0;
  const fees = calculateTikTokFees(input);
  const shippingServiceFeeCents = calculateShippingServiceFeeCents(input.priceCents);
  const taxCents = roundBasisPointsAmount(input.priceCents, taxBps);
  const extraPercentCents = roundBasisPointsAmount(input.priceCents, extraPercentBps);
  const totalDeductionsCents =
    fees.totalFeeCents +
    shippingServiceFeeCents +
    taxCents +
    extraPercentCents +
    extraFixedCents;
  const netReceivableCents = input.priceCents - totalDeductionsCents;
  const profitCents = netReceivableCents - input.costCents;

  return {
    priceCents: input.priceCents,
    costCents: input.costCents,
    fees,
    shippingServiceFeeCents,
    taxCents,
    extraPercentCents,
    extraFixedCents,
    totalDeductionsCents,
    netReceivableCents,
    profitCents,
    marginBps: calculateMarginBps(profitCents, input.priceCents),
    policyVersion: TIKTOK_POLICY_VERSION
  };
}

function validateScenarioInput(input: TikTokScenarioInput): void {
  assertPositivePrice(input.priceCents);
  assertNonNegativeCents(input.costCents, "costCents");
  assertNonNegativeBasisPoints(input.taxBps ?? 0, "taxBps");
  assertNonNegativeBasisPoints(input.extraPercentBps ?? 0, "extraPercentBps");
  assertNonNegativeCents(input.extraFixedCents ?? 0, "extraFixedCents");
}

export function findMinimumTikTokPrice(input: TikTokTargetInput): TikTokScenario {
  validateTargetInput(input);

  const minimumPriceCents = Math.max(input.minimumPriceCents ?? 1, 1);
  for (const band of SEARCH_BANDS) {
    const low = Math.max(band.minimum, minimumPriceCents);
    const high = band.maximum;
    if (low > high) continue;

    const candidate = searchBand(input, low, high);
    if (candidate) return candidate;
  }

  throw new RangeError(
    `Margem de ${input.desiredMarginBps} bps inalcançável até ` +
    `${MAX_MARKETPLACE_PRICE_CENTS} centavos`
  );
}

// Dentro de uma faixa de comissao fixa, a margem cresce de forma
// monotonica com o preco (taxa proporcional constante, custo fixo diluido
// por um preco maior) - inclusive atravessando o teto da taxa de envio,
// que so passa a ficar constante (nunca reduz a margem). Isso garante que
// a busca binaria encontra o menor preco que atinge a meta.
function searchBand(
  input: TikTokTargetInput,
  low: number,
  high: number
): TikTokScenario | null {
  const highScenario = evaluateAt(input, high);
  if (!meetsTarget(highScenario, input)) return null;

  const lowScenario = evaluateAt(input, low);
  if (meetsTarget(lowScenario, input)) return lowScenario;

  let lo = low;
  let hi = high;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (meetsTarget(evaluateAt(input, mid), input)) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return evaluateAt(input, lo);
}

function evaluateAt(input: TikTokTargetInput, priceCents: number): TikTokScenario {
  return evaluateTikTokPrice({
    priceCents,
    costCents: input.costCents,
    taxBps: input.taxBps,
    extraPercentBps: input.extraPercentBps,
    extraFixedCents: input.extraFixedCents
  });
}

function meetsTarget(scenario: TikTokScenario, input: TikTokTargetInput): boolean {
  return scenario.marginBps >= input.desiredMarginBps;
}

function validateTargetInput(input: TikTokTargetInput): void {
  validateScenarioInput({ ...input, priceCents: 1 });
  assertNonNegativeBasisPoints(input.desiredMarginBps, "desiredMarginBps");
  if (input.minimumPriceCents !== undefined) {
    assertPositivePrice(input.minimumPriceCents);
    if (input.minimumPriceCents > MAX_MARKETPLACE_PRICE_CENTS) {
      throw new RangeError(
        `minimumPriceCents não pode exceder ${MAX_MARKETPLACE_PRICE_CENTS}`
      );
    }
  }
}

function assertPositivePrice(priceCents: number): void {
  assertNonNegativeCents(priceCents, "priceCents");
  if (priceCents === 0) {
    throw new RangeError("priceCents deve ser maior que zero");
  }
  if (priceCents > MAX_MARKETPLACE_PRICE_CENTS) {
    throw new RangeError(
      `priceCents não pode exceder ${MAX_MARKETPLACE_PRICE_CENTS}`
    );
  }
}

function assertSafeInteger(value: number, fieldName: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${fieldName} deve ser um inteiro seguro`);
  }
}

function assertNonNegativeCents(value: number, fieldName: string): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

function assertNonNegativeBasisPoints(value: number, fieldName: string): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

function roundBasisPointsAmount(amountCents: number, basisPoints: number): number {
  assertNonNegativeCents(amountCents, "amountCents");
  assertNonNegativeBasisPoints(basisPoints, "basisPoints");
  return Math.round(amountCents * basisPoints / BASIS_POINTS_SCALE);
}

function calculateMarginBps(profitCents: number, priceCents: number): number {
  assertSafeInteger(profitCents, "profitCents");
  assertNonNegativeCents(priceCents, "priceCents");
  if (priceCents === 0) {
    throw new RangeError("priceCents deve ser maior que zero");
  }
  return Math.round(profitCents * BASIS_POINTS_SCALE / priceCents);
}
