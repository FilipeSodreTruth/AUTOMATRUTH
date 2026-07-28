export const SHOPEE_POLICY_VERSION = "shopee-br-2026-03";
const BASIS_POINTS_SCALE = 10_000;
const MAX_MARKETPLACE_PRICE_CENTS = 100_000_000;

export type ShopeeSellerType =
  | "cnpj"
  | "cpf_under_450"
  | "cpf_over_450";

export type ShopeeFeeInput = {
  priceCents: number;
  sellerType?: ShopeeSellerType;
};

export type ShopeeFeeBreakdown = {
  percentBps: number;
  percentFeeCents: number;
  fixedFeeCents: number;
  cpfExtraCents: number;
  totalFeeCents: number;
  pixSubsidyBps: number;
};

export type ShopeeScenarioInput = {
  priceCents: number;
  costCents: number;
  sellerType?: ShopeeSellerType;
  taxBps?: number;
  extraPercentBps?: number;
  extraFixedCents?: number;
  sellerShippingCostCents?: number;
};

export type ShopeeTargetInput = Omit<ShopeeScenarioInput, "priceCents"> & {
  desiredMarginBps: number;
  minimumPriceCents?: number;
};

export type ShopeeScenario = {
  priceCents: number;
  costCents: number;
  fees: ShopeeFeeBreakdown;
  taxCents: number;
  extraPercentCents: number;
  extraFixedCents: number;
  sellerShippingCostCents: number;
  totalDeductionsCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
  policyVersion: typeof SHOPEE_POLICY_VERSION;
};

type ShopeePolicy = {
  version: typeof SHOPEE_POLICY_VERSION;
  cpfOver450ExtraCents(priceCents: number): number;
};

const SHOPEE_POLICY: ShopeePolicy = {
  version: SHOPEE_POLICY_VERSION,
  cpfOver450ExtraCents(priceCents) {
    return Math.min(300, Math.round(priceCents / 4));
  }
};

const SEARCH_BANDS = [
  { minimum: 1, maximum: 799 },
  { minimum: 800, maximum: 1_197 },
  { minimum: 1_198, maximum: 7_999 },
  { minimum: 8_000, maximum: 9_999 },
  { minimum: 10_000, maximum: 19_999 },
  { minimum: 20_000, maximum: MAX_MARKETPLACE_PRICE_CENTS }
] as const;

export function calculateShopeeFees(
  input: ShopeeFeeInput
): ShopeeFeeBreakdown {
  assertPositivePrice(input.priceCents);
  const sellerType = input.sellerType ?? "cnpj";
  assertSellerType(sellerType);

  const percentBps = input.priceCents < 8_000 ? 2_000 : 1_400;
  const percentFeeCents = roundBasisPointsAmount(
    input.priceCents,
    percentBps
  );
  const fixedFeeCents = fixedFeeForPrice(input.priceCents);
  const cpfExtraCents = sellerType === "cpf_over_450"
    ? SHOPEE_POLICY.cpfOver450ExtraCents(input.priceCents)
    : 0;

  return {
    percentBps,
    percentFeeCents,
    fixedFeeCents,
    cpfExtraCents,
    totalFeeCents:
      percentFeeCents + fixedFeeCents + cpfExtraCents,
    pixSubsidyBps: pixSubsidyForPrice(input.priceCents)
  };
}

export function evaluateShopeePrice(
  input: ShopeeScenarioInput
): ShopeeScenario {
  validateScenarioInput(input);

  const taxBps = input.taxBps ?? 0;
  const extraPercentBps = input.extraPercentBps ?? 0;
  const extraFixedCents = input.extraFixedCents ?? 0;
  const sellerShippingCostCents =
    input.sellerShippingCostCents ?? 0;
  const fees = calculateShopeeFees(input);
  const taxCents = roundBasisPointsAmount(input.priceCents, taxBps);
  const extraPercentCents = roundBasisPointsAmount(
    input.priceCents,
    extraPercentBps
  );
  const totalDeductionsCents =
    fees.totalFeeCents +
    taxCents +
    extraPercentCents +
    extraFixedCents +
    sellerShippingCostCents;
  const netReceivableCents =
    input.priceCents - totalDeductionsCents;
  const profitCents = netReceivableCents - input.costCents;

  return {
    priceCents: input.priceCents,
    costCents: input.costCents,
    fees,
    taxCents,
    extraPercentCents,
    extraFixedCents,
    sellerShippingCostCents,
    totalDeductionsCents,
    netReceivableCents,
    profitCents,
    marginBps: calculateMarginBps(profitCents, input.priceCents),
    policyVersion: SHOPEE_POLICY.version
  };
}

export function findMinimumShopeePrice(
  input: ShopeeTargetInput
): ShopeeScenario {
  validateTargetInput(input);

  const minimumPriceCents = Math.max(input.minimumPriceCents ?? 1, 1);
  let upperBound = minimumPriceCents;
  while (true) {
    const candidate = findFirstCandidateUpTo(
      input,
      minimumPriceCents,
      upperBound
    );
    if (candidate) return candidate;

    if (upperBound === MAX_MARKETPLACE_PRICE_CENTS) {
      throw new RangeError(
        `Margem de ${input.desiredMarginBps} bps inalcançável até ` +
        `${MAX_MARKETPLACE_PRICE_CENTS} centavos`
      );
    }
    upperBound = Math.min(
      MAX_MARKETPLACE_PRICE_CENTS,
      upperBound * 2
    );
  }
}

function findFirstCandidateUpTo(
  input: ShopeeTargetInput,
  minimumPriceCents: number,
  upperBound: number
): ShopeeScenario | null {
  for (const band of SEARCH_BANDS) {
    const low = Math.max(band.minimum, minimumPriceCents);
    const high = Math.min(band.maximum, upperBound);
    if (low > high) continue;

    const candidate = findCandidateInBand(input, low, high);
    if (candidate) return candidate;
  }
  return null;
}

function fixedFeeForPrice(priceCents: number): number {
  if (priceCents < 800) return Math.round(priceCents / 2);
  if (priceCents < 8_000) return 400;
  if (priceCents < 10_000) return 1_600;
  if (priceCents < 20_000) return 2_000;
  return 2_600;
}

function pixSubsidyForPrice(priceCents: number): number {
  if (priceCents < 8_000) return 0;
  if (priceCents < 50_000) return 500;
  return 800;
}

function findCandidateInBand(
  input: ShopeeTargetInput,
  bandLow: number,
  bandHigh: number
): ShopeeScenario | null {
  const rates = proportionalRatesAt(input, bandLow);
  const roundingTerms = rates.filter((rate) => rate !== 0).length;
  const totalRateBps = rates.reduce((sum, rate) => sum + rate, 0);
  const constantCents = constantDeductionsAt(input, bandLow);

  // Math.round(margin) >= T equivale a:
  // D*P >= 20000*(C + E), onde
  // D = 20001 - 2*(R + T) e cada termo arredondado contribui
  // erro E entre -1/2 e +1/2 centavo.
  const slope =
    20_001 - 2 * (totalRateBps + input.desiredMarginBps);
  const necessaryNumerator =
    20_000 * constantCents - 10_000 * roundingTerms;

  if (slope > 0) {
    const scanStart = Math.max(
      bandLow,
      Math.ceil(necessaryNumerator / slope)
    );
    if (scanStart > bandHigh) return null;

    const sufficientPrice = Math.ceil(
      (
        20_000 * constantCents +
        10_000 * roundingTerms
      ) / slope
    );
    const scanEnd = Math.min(
      bandHigh,
      Math.max(scanStart, sufficientPrice)
    );
    return scanForCandidate(input, scanStart, scanEnd);
  }

  if (slope === 0) {
    if (necessaryNumerator > 0) return null;

    // Os resíduos de round(P*r/10000) se repetem após 10.000
    // centavos para todo r inteiro em bps. Um período completo prova
    // existência ou ausência sem percorrer a faixa inteira.
    const scanEnd = Math.min(bandHigh, bandLow + 9_999);
    return scanForCandidate(input, bandLow, scanEnd);
  }

  if (necessaryNumerator >= 0) return null;
  const lastNecessaryPrice = Math.floor(
    necessaryNumerator / slope
  );
  const scanEnd = Math.min(bandHigh, lastNecessaryPrice);
  if (scanEnd < bandLow) return null;
  return scanForCandidate(input, bandLow, scanEnd);
}

function scanForCandidate(
  input: ShopeeTargetInput,
  scanStart: number,
  scanEnd: number
): ShopeeScenario | null {
  for (
    let priceCents = scanStart;
    priceCents <= scanEnd;
    priceCents++
  ) {
    const scenario = evaluateTargetAt(input, priceCents);
    if (meetsTarget(scenario, input)) return scenario;
  }
  return null;
}

function proportionalRatesAt(
  input: ShopeeTargetInput,
  priceCents: number
): number[] {
  const sellerType = input.sellerType ?? "cnpj";
  return [
    priceCents < 8_000 ? 2_000 : 1_400,
    input.taxBps ?? 0,
    input.extraPercentBps ?? 0,
    priceCents < 800 ? 5_000 : 0,
    sellerType === "cpf_over_450" && priceCents < 1_198
      ? 2_500
      : 0
  ];
}

function constantDeductionsAt(
  input: ShopeeTargetInput,
  priceCents: number
): number {
  const sellerType = input.sellerType ?? "cnpj";
  return (
    input.costCents +
    (input.extraFixedCents ?? 0) +
    (input.sellerShippingCostCents ?? 0) +
    (priceCents < 800 ? 0 : fixedFeeForPrice(priceCents)) +
    (
      sellerType === "cpf_over_450" && priceCents >= 1_198
        ? 300
        : 0
    )
  );
}

function evaluateTargetAt(
  input: ShopeeTargetInput,
  priceCents: number
): ShopeeScenario {
  return evaluateShopeePrice({
    priceCents,
    costCents: input.costCents,
    sellerType: input.sellerType,
    taxBps: input.taxBps,
    extraPercentBps: input.extraPercentBps,
    extraFixedCents: input.extraFixedCents,
    sellerShippingCostCents: input.sellerShippingCostCents
  });
}

function meetsTarget(
  scenario: ShopeeScenario,
  input: ShopeeTargetInput
): boolean {
  return scenario.marginBps >= input.desiredMarginBps;
}

function validateScenarioInput(input: ShopeeScenarioInput): void {
  assertPositivePrice(input.priceCents);
  assertNonNegativeCents(input.costCents, "costCents");
  assertSellerType(input.sellerType ?? "cnpj");
  assertNonNegativeBasisPoints(input.taxBps ?? 0, "taxBps");
  assertNonNegativeBasisPoints(
    input.extraPercentBps ?? 0,
    "extraPercentBps"
  );
  assertNonNegativeCents(
    input.extraFixedCents ?? 0,
    "extraFixedCents"
  );
  assertNonNegativeCents(
    input.sellerShippingCostCents ?? 0,
    "sellerShippingCostCents"
  );
}

function validateTargetInput(input: ShopeeTargetInput): void {
  validateScenarioInput({ ...input, priceCents: 1 });
  assertNonNegativeBasisPoints(
    input.desiredMarginBps,
    "desiredMarginBps"
  );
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

function assertSellerType(
  sellerType: ShopeeSellerType
): void {
  if (
    sellerType !== "cnpj" &&
    sellerType !== "cpf_under_450" &&
    sellerType !== "cpf_over_450"
  ) {
    throw new RangeError(`sellerType inválido: ${String(sellerType)}`);
  }
}

function assertSafeInteger(value: number, fieldName: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${fieldName} deve ser um inteiro seguro`);
  }
}

function assertNonNegativeCents(
  value: number,
  fieldName: string
): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

function assertNonNegativeBasisPoints(
  value: number,
  fieldName: string
): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

function roundBasisPointsAmount(
  amountCents: number,
  basisPoints: number
): number {
  assertNonNegativeCents(amountCents, "amountCents");
  assertNonNegativeBasisPoints(basisPoints, "basisPoints");
  return Math.round(amountCents * basisPoints / BASIS_POINTS_SCALE);
}

function calculateMarginBps(
  profitCents: number,
  priceCents: number
): number {
  assertSafeInteger(profitCents, "profitCents");
  assertNonNegativeCents(priceCents, "priceCents");
  if (priceCents === 0) {
    throw new RangeError("priceCents deve ser maior que zero");
  }
  return Math.round(profitCents * BASIS_POINTS_SCALE / priceCents);
}
