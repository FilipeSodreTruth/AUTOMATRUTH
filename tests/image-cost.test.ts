import { describe, it, expect } from "vitest";
import { estimateImageUsd, imageUsdFromTokens, usdToBrl } from "@/lib/image-cost";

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

  // Dias FECHADOS conferidos contra os 3 componentes do painel da OpenAI.
  it("reproduz o dia 19/08 do painel (US$ 28,81 em 430 fotos)", () => {
    const dia = imageUsdFromTokens("gpt-image-2", { input: 1_742_020, output: 754_634 })!;
    expect(dia).toBeCloseTo(28.81, 0);
    expect(dia / 430).toBeCloseTo(0.067, 2);
  });

  it("reproduz o dia 23/08 do painel (US$ 19,66 em 287 fotos)", () => {
    const dia = imageUsdFromTokens("gpt-image-2", { input: 1_145_704, output: 503_972 })!;
    expect(dia).toBeCloseTo(19.66, 0);
    expect(dia / 287).toBeCloseTo(0.0685, 2);
  });

  // A tarifa e ESTAVEL: dois dias separados por 4 dias e volumes diferentes (430 x 287)
  // caem no mesmo custo por foto. Nao houve mudanca de preco no periodo.
  it("custo por foto nao muda entre 19 e 23/08", () => {
    const d19 = imageUsdFromTokens("gpt-image-2", { input: 1_742_020, output: 754_634 })! / 430;
    const d23 = imageUsdFromTokens("gpt-image-2", { input: 1_145_704, output: 503_972 })! / 287;
    expect(d23 / d19).toBeCloseTo(1, 1);
  });

  it("modelo sem tarifa calibrada devolve null (cai na estimativa)", () => {
    expect(imageUsdFromTokens("gpt-image-1.5", { input: 1000, output: 1000 })).toBeNull();
  });

  it("gpt-image-2.5 tem tarifa (sem isso o PaidImageLog grava so a referencia)", () => {
    for (const m of ["gpt-image-2.5-flare", "gpt-image-2.5-sunburst"]) {
      expect(imageUsdFromTokens(m, { input: 1000, output: 1000 })).not.toBeNull();
      expect(estimateImageUsd(m, "medium", false)).toBeGreaterThan(0);
    }
  });

  it("resposta sem tokens devolve null", () => {
    expect(imageUsdFromTokens("gpt-image-2", { input: null, output: 1000 })).toBeNull();
    expect(imageUsdFromTokens("gpt-image-2", null)).toBeNull();
  });
});

describe("custos oficiais GPT Image 2.6", () => {
  it.each(["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"])("estima output medium 1024 pelo calculador oficial para %s", model => {
    expect(estimateImageUsd(model, "medium", false)).toBeCloseTo(0.04347, 8);
    expect(estimateImageUsd(model, "medium", true)).toBeCloseTo(0.05547, 8);
  });
  it("calcula texto a US$5/M, imagem a US$8/M e output a US$30/M", () => {
    expect(imageUsdFromTokens("gpt-image-2.6-sunburst", { input: 300, output: 1000, inputText: 100, inputImage: 200 })).toBeCloseTo(0.0321, 8);
  });
  it("sem detalhes, aplica teto conservador ao input, sem usar tarifa historica de outro modelo", () => {
    expect(imageUsdFromTokens("gpt-image-2.6-flare", { input: 300, output: 1000 })).toBeCloseTo(0.0324, 8);
    expect(imageUsdFromTokens("gpt-image-2.6-flare", { input: null, output: 1000 })).toBeNull();
  });
});
