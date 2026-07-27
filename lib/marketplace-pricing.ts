export const BASIS_POINTS_SCALE = 10_000;
export const MAX_MARKETPLACE_PRICE_CENTS = 100_000_000;

export type MoneyCents = number;
export type BasisPoints = number;

export function assertSafeInteger(
  value: number,
  fieldName: string
): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${fieldName} deve ser um inteiro seguro`);
  }
}

export function assertNonNegativeCents(
  value: number,
  fieldName: string
): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

export function assertNonNegativeBasisPoints(
  value: number,
  fieldName: string
): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

export function roundBasisPointsAmount(
  amountCents: MoneyCents,
  basisPoints: BasisPoints
): MoneyCents {
  assertNonNegativeCents(amountCents, "amountCents");
  assertNonNegativeBasisPoints(basisPoints, "basisPoints");
  return Math.round(amountCents * basisPoints / BASIS_POINTS_SCALE);
}

export function calculateMarginBps(
  profitCents: MoneyCents,
  priceCents: MoneyCents
): BasisPoints {
  assertSafeInteger(profitCents, "profitCents");
  assertNonNegativeCents(priceCents, "priceCents");
  if (priceCents === 0) {
    throw new RangeError("priceCents deve ser maior que zero");
  }
  return Math.round(profitCents * BASIS_POINTS_SCALE / priceCents);
}

export function moneyToCents(
  value: number,
  fieldName: string
): MoneyCents {
  assertNonNegativeNumber(value, fieldName);
  const cents = Math.round(value * 100);
  assertNonNegativeCents(cents, fieldName);
  return cents;
}

export function centsToMoney(value: MoneyCents): number {
  assertNonNegativeCents(value, "value");
  return value / 100;
}

export function percentToBasisPoints(
  value: number,
  fieldName: string
): BasisPoints {
  assertNonNegativeNumber(value, fieldName);
  const basisPoints = Math.round(value * 100);
  assertNonNegativeBasisPoints(basisPoints, fieldName);
  return basisPoints;
}

export function basisPointsToPercent(value: BasisPoints): number {
  assertNonNegativeBasisPoints(value, "value");
  return value / 100;
}

function assertNonNegativeNumber(
  value: number,
  fieldName: string
): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${fieldName} deve ser um número finito`);
  }
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}
