import { describe, it, expect } from "vitest";
import { buildProductCopyPrompt } from "@/lib/ai-copy";

function minimalProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    originalName: "Produto Teste",
    rawSpreadsheetData: null,
    decisions: [],
    candidates: [],
    ...overrides
  } as any;
}

describe("buildProductCopyPrompt - padrao de titulo de produtos parecidos", () => {
  it("inclui o bloco de padrao quando ha exemplos", () => {
    const prompt = buildProductCopyPrompt(minimalProduct(), undefined, undefined, [], null, {
      titlePatternExamples: [
        { originalName: "União Regular Flare 3/4 SAE Latão", titleSeo: "União Flare 3/4 SAE Latão para Refrigeração" }
      ]
    });
    expect(prompt).toContain("Padrao de titulo usado em produtos PARECIDOS");
    expect(prompt).toContain("União Regular Flare 3/4 SAE Latão");
    expect(prompt).toContain("União Flare 3/4 SAE Latão para Refrigeração");
  });

  it("omite o bloco quando opts.titlePatternExamples esta vazio", () => {
    const prompt = buildProductCopyPrompt(minimalProduct(), undefined, undefined, [], null, { titlePatternExamples: [] });
    expect(prompt).not.toContain("Padrao de titulo usado em produtos PARECIDOS");
  });

  it("omite o bloco quando opts nao e informado (chamada antiga, compatibilidade)", () => {
    const prompt = buildProductCopyPrompt(minimalProduct());
    expect(prompt).not.toContain("Padrao de titulo usado em produtos PARECIDOS");
  });
});
