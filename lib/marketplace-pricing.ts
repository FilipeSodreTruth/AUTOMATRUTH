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
