// Precos PUBLICOS de output (1024x1024), jun/2026 — confirmar com a usage real.
export const IMAGE_OUTPUT_USD: Record<string, Record<string, number>> = {
  "gpt-image-1-mini": { low: 0.005, medium: 0.011, high: 0.036 },
  "gpt-image-1.5": { low: 0.009, medium: 0.034, high: 0.133 },
  "gpt-image-2": { low: 0.006, medium: 0.053, high: 0.211 },
};

// Custo de input de UMA imagem de referencia (~$8/M tokens => ~$0.012/img 1024).
export const REFERENCE_INPUT_USD = 0.012;

export function estimateImageUsd(model: string, quality: string, withReference: boolean): number {
  const output = IMAGE_OUTPUT_USD[model]?.[quality] ?? 0;
  return output + (withReference ? REFERENCE_INPUT_USD : 0);
}

export function usdToBrl(usd: number, rate = 5.5): number {
  return usd * rate;
}
