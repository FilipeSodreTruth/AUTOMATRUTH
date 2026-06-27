import { describe, it, expect } from "vitest";
import { estimateImageUsd, usdToBrl } from "@/lib/image-cost";

describe("image-cost", () => {
  it("mini medium + referencia = output + input", () => {
    expect(estimateImageUsd("gpt-image-1-mini", "medium", true)).toBeCloseTo(0.011 + 0.012, 6);
  });

  it("mini medium sem referencia = so output", () => {
    expect(estimateImageUsd("gpt-image-1-mini", "medium", false)).toBeCloseTo(0.011, 6);
  });

  it("modelo/quality desconhecido = 0 de output (+ referencia se houver)", () => {
    expect(estimateImageUsd("zzz", "ultra", true)).toBeCloseTo(0.012, 6);
  });

  it("converte USD->BRL com a taxa", () => {
    expect(usdToBrl(4.6, 5.5)).toBeCloseTo(25.3, 6);
  });

  it("100 produtos (200 cards mini medium + 1 ref) <= ~R$26", () => {
    const perCard = estimateImageUsd("gpt-image-1-mini", "medium", true);
    expect(usdToBrl(perCard * 200, 5.5)).toBeLessThanOrEqual(26);
  });
});
