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

// Menor preco em que round(P * SHIPPING_SERVICE_FEE_BPS / BASIS_POINTS_SCALE)
// ultrapassa o teto de R$50 - a partir daqui a taxa de envio deixa de ser
// proporcional e passa a ser um valor fixo (SHIPPING_SERVICE_FEE_CAP_CENTS).
// Confirme por conta propria: round(83_341 * 600 / 10_000) = 5_000 (ainda
// dentro do teto sem o cap agir); round(83_342 * 600 / 10_000) = 5_001
// (excede, o cap passa a valer). Escreva um teste que confirma esse valor
// direto contra calculateTikTokFees/evaluateTikTokPrice em vez de so
// confiar neste comentario.
const SHIPPING_CAP_ENGAGE_CENTS = 83_342;

const SEARCH_BANDS = [
  { minimum: 1, maximum: COMMISSION_THRESHOLD_CENTS - 1 },
  { minimum: COMMISSION_THRESHOLD_CENTS, maximum: SHIPPING_CAP_ENGAGE_CENTS - 1 },
  { minimum: SHIPPING_CAP_ENGAGE_CENTS, maximum: MAX_MARKETPLACE_PRICE_CENTS }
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

    const candidate = findCandidateInBand(input, low, high);
    if (candidate) return candidate;
  }

  throw new RangeError(
    `Margem de ${input.desiredMarginBps} bps inalcançável até ` +
    `${MAX_MARKETPLACE_PRICE_CENTS} centavos`
  );
}

// Dentro de uma faixa, todas as taxas proporcionais (comissao, imposto,
// encargo extra, frete) tem bps CONSTANTE - so assim a janela de busca
// abaixo (por cota de erro de arredondamento, o mesmo metodo que
// lib/shopee-pricing.ts:findCandidateInBand ja usa em producao) vale.
// Cruzar o limite de comissao ou o teto da taxa de envio muda as taxas,
// por isso cada faixa e resolvida separadamente, da mais barata pra mais
// cara.
function proportionalRatesAt(input: TikTokTargetInput, priceCents: number): number[] {
  const percentBps = priceCents < COMMISSION_THRESHOLD_CENTS
    ? LOW_PRICE_PERCENT_BPS
    : HIGH_PRICE_PERCENT_BPS;
  const shippingBps = priceCents < SHIPPING_CAP_ENGAGE_CENTS
    ? SHIPPING_SERVICE_FEE_BPS
    : 0; // acima do teto a taxa de envio vira valor fixo (constantDeductionsAt), nao mais proporcional
  return [
    percentBps,
    input.taxBps ?? 0,
    input.extraPercentBps ?? 0,
    shippingBps
  ];
}

function constantDeductionsAt(input: TikTokTargetInput, priceCents: number): number {
  const fixedFeeCents = priceCents < COMMISSION_THRESHOLD_CENTS
    ? LOW_PRICE_FIXED_FEE_CENTS
    : HIGH_PRICE_FIXED_FEE_CENTS;
  const cappedShippingCents = priceCents >= SHIPPING_CAP_ENGAGE_CENTS
    ? SHIPPING_SERVICE_FEE_CAP_CENTS
    : 0;
  return (
    input.costCents +
    (input.extraFixedCents ?? 0) +
    fixedFeeCents +
    cappedShippingCents
  );
}

// Resolve o menor preco na faixa [bandLow, bandHigh] que atinge a margem
// alvo. Mesmo metodo de lib/shopee-pricing.ts:findCandidateInBand: usa a
// cota de erro de arredondamento (cada termo arredondado contribui erro
// entre -1/2 e +1/2 centavo) pra achar uma janela pequena e SEGURA de
// precos candidatos, depois varre essa janela com o calculo exato
// (evaluateAt) - nunca assume monotonicidade direto.
function findCandidateInBand(
  input: TikTokTargetInput,
  bandLow: number,
  bandHigh: number
): TikTokScenario | null {
  const rates = proportionalRatesAt(input, bandLow);
  const roundingTerms = rates.filter((rate) => rate !== 0).length;
  const totalRateBps = rates.reduce((sum, rate) => sum + rate, 0);
  const constantCents = constantDeductionsAt(input, bandLow);

  const slope = 20_001 - 2 * (totalRateBps + input.desiredMarginBps);
  const necessaryNumerator = 20_000 * constantCents - 10_000 * roundingTerms;

  if (slope > 0) {
    const scanStart = Math.max(bandLow, Math.ceil(necessaryNumerator / slope));
    if (scanStart > bandHigh) return null;

    const sufficientPrice = Math.ceil(
      (20_000 * constantCents + 10_000 * roundingTerms) / slope
    );
    const scanEnd = Math.min(bandHigh, Math.max(scanStart, sufficientPrice));
    return scanForCandidate(input, scanStart, scanEnd);
  }

  if (slope === 0) {
    if (necessaryNumerator > 0) return null;
    const scanEnd = Math.min(bandHigh, bandLow + 9_999);
    return scanForCandidate(input, bandLow, scanEnd);
  }

  if (necessaryNumerator >= 0) return null;
  const lastNecessaryPrice = Math.floor(necessaryNumerator / slope);
  const scanEnd = Math.min(bandHigh, lastNecessaryPrice);
  if (scanEnd < bandLow) return null;
  return scanForCandidate(input, bandLow, scanEnd);
}

function scanForCandidate(
  input: TikTokTargetInput,
  scanStart: number,
  scanEnd: number
): TikTokScenario | null {
  for (let priceCents = scanStart; priceCents <= scanEnd; priceCents++) {
    const scenario = evaluateAt(input, priceCents);
    if (meetsTarget(scenario, input)) return scenario;
  }
  return null;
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
