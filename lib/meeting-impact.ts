import type { compareAt } from "./sales-meeting";

export type SaleResult = NonNullable<ReturnType<typeof compareAt>>;

export function priceImpact(base: SaleResult, match: SaleResult) {
  // A classificação vem do cálculo inteiro, antes de arredondar a margem para a tela.
  const state =
    match.status === "Prejuízo"
      ? "loss"
      : match.status === "Equilíbrio"
        ? "even"
        : match.status === "Atinge a meta"
          ? "meets"
          : "below";
  const delta = match.contribution - base.contribution;
  // Só há volume compensatório quando cada unidade ainda contribui positivamente.
  const extraVolume = delta < 0 && match.contribution > 0 ? (-delta * 100) / match.contribution : null;
  return { state, delta, extraVolume };
}

// A escala é compartilhada pelas duas barras. Valores negativos partem do zero para a esquerda.
export function impactScale(values: number[]) {
  const step = (n: number) => 10 ** Math.floor(Math.log10(n || 1)) / 2;
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const low = Math.floor(min / step(-min)) * step(-min);
  const high = Math.ceil(max / step(max)) * step(max);
  const at = (n: number) => (100 * (n - low)) / (high - low || 1);
  return { zero: at(0), at };
}
