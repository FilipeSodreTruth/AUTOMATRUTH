import { describe, expect, it } from "vitest";

import {
  TIKTOK_POLICY_VERSION,
  calculateTikTokFees,
  evaluateTikTokPrice,
  findMinimumTikTokPrice,
  findTikTokPriceForReceivable
} from "@/lib/tiktok-pricing";

describe("comissao TikTok Shop 2026", () => {
  it.each([
    { priceCents: 3_000, percentBps: 1_000, percentFeeCents: 300, fixedFeeCents: 400, totalFeeCents: 700 },
    { priceCents: 4_999, percentBps: 1_000, percentFeeCents: 500, fixedFeeCents: 400, totalFeeCents: 900 },
    { priceCents: 5_000, percentBps: 600, percentFeeCents: 300, fixedFeeCents: 600, totalFeeCents: 900 },
    { priceCents: 8_000, percentBps: 600, percentFeeCents: 480, fixedFeeCents: 600, totalFeeCents: 1_080 }
  ])(
    "priceCents=$priceCents -> percentBps=$percentBps fixedFeeCents=$fixedFeeCents",
    ({ priceCents, percentBps, percentFeeCents, fixedFeeCents, totalFeeCents }) => {
      expect(calculateTikTokFees({ priceCents })).toEqual({
        percentBps,
        percentFeeCents,
        fixedFeeCents,
        totalFeeCents
      });
    }
  );
});

describe("evaluateTikTokPrice", () => {
  it("preco R$80, custo R$30, sem imposto/encargo extra", () => {
    const scenario = evaluateTikTokPrice({ priceCents: 8_000, costCents: 3_000 });
    expect(scenario).toEqual({
      priceCents: 8_000,
      costCents: 3_000,
      fees: {
        percentBps: 600,
        percentFeeCents: 480,
        fixedFeeCents: 600,
        totalFeeCents: 1_080
      },
      shippingServiceFeeCents: 480,
      taxCents: 0,
      extraPercentCents: 0,
      extraFixedCents: 0,
      totalDeductionsCents: 1_560,
      netReceivableCents: 6_440,
      profitCents: 3_440,
      marginBps: 4_300,
      policyVersion: TIKTOK_POLICY_VERSION
    });
  });

  it("teto de R$50 na taxa de envio: preco alto capa a taxa proporcional", () => {
    const scenario = evaluateTikTokPrice({ priceCents: 100_000, costCents: 30_000 });
    expect(scenario.fees).toEqual({
      percentBps: 600,
      percentFeeCents: 6_000,
      fixedFeeCents: 600,
      totalFeeCents: 6_600
    });
    expect(scenario.shippingServiceFeeCents).toBe(5_000);
  });

  it("aplica imposto e encargo extra sobre o preco", () => {
    const scenario = evaluateTikTokPrice({
      priceCents: 8_000,
      costCents: 3_000,
      taxBps: 600,
      extraPercentBps: 200,
      extraFixedCents: 150
    });
    expect(scenario.taxCents).toBe(480);
    expect(scenario.extraPercentCents).toBe(160);
    expect(scenario.extraFixedCents).toBe(150);
    expect(scenario.totalDeductionsCents).toBe(1_080 + 480 + 480 + 160 + 150);
  });
});

describe("findMinimumTikTokPrice", () => {
  it("resolve dentro da faixa abaixo de R$50 (comissao 10%+R$4)", () => {
    const scenario = findMinimumTikTokPrice({
      costCents: 1_000,
      desiredMarginBps: 1_000
    });
    expect(scenario.priceCents).toBe(1_893);
    expect(scenario.marginBps).toBeGreaterThanOrEqual(1_000);
    // preco-1 nao deve atingir a meta - confirma que 1893 e o minimo, nao so "um" preco valido
    const oneCentLess = evaluateTikTokPrice({ priceCents: 1_892, costCents: 1_000 });
    expect(oneCentLess.marginBps).toBeLessThan(1_000);
  });

  it("resolve cruzando pra faixa >= R$50 (comissao cai pra 6%+R$6)", () => {
    const scenario = findMinimumTikTokPrice({
      costCents: 3_000,
      desiredMarginBps: 2_000
    });
    expect(scenario.priceCents).toBe(5_295);
    expect(scenario.marginBps).toBe(2_000);
    const oneCentLess = evaluateTikTokPrice({ priceCents: 5_294, costCents: 3_000 });
    expect(oneCentLess.marginBps).toBeLessThan(2_000);
  });

  it("respeita minimumPriceCents quando informado", () => {
    const scenario = findMinimumTikTokPrice({
      costCents: 1_000,
      desiredMarginBps: 0,
      minimumPriceCents: 10_000
    });
    expect(scenario.priceCents).toBe(10_000);
  });

  it("lanca RangeError quando a margem e inalcancavel", () => {
    expect(() =>
      findMinimumTikTokPrice({ costCents: 1_000, desiredMarginBps: 9_900 })
    ).toThrow(RangeError);
  });
});

describe("findMinimumTikTokPrice - varredura de regressao contra forca bruta", () => {
  it("bate com uma varredura linear (forca bruta) em uma amostra ampla de custo x margem alvo", () => {
    const costsCents = [0, 500, 1_000, 3_000, 4_999, 5_000, 10_000, 50_000, 83_000, 83_342, 100_000];
    const targets = [0, 500, 1_000, 1_500, 2_000, 3_000, 5_000, 9_000];
    for (const costCents of costsCents) {
      for (const desiredMarginBps of targets) {
        let bruteForce: number | null = null;
        for (let priceCents = 1; priceCents <= 200_000; priceCents++) {
          const scenario = evaluateTikTokPrice({ priceCents, costCents });
          if (scenario.marginBps >= desiredMarginBps) {
            bruteForce = priceCents;
            break;
          }
        }
        if (bruteForce === null) continue; // meta inalcancavel nessa faixa varrida, pula
        const found = findMinimumTikTokPrice({ costCents, desiredMarginBps });
        expect(found.priceCents).toBe(bruteForce);
      }
    }
  });
});

describe("findTikTokPriceForReceivable", () => {
  it("resolve o menor preco cujo recebivel liquido atinge o alvo (faixa baixa, <R$50)", () => {
    const scenario = findTikTokPriceForReceivable({
      costCents: 0,
      desiredNetReceivableCents: 2_000
    });

    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(2_000);
    // Minimalidade: um centavo a menos de preco NAO deveria atingir o alvo -
    // trava que a busca acha o MENOR preco, nao so um preco qualquer que serve.
    const oneCentLess = evaluateTikTokPrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(2_000);
  });

  it("resolve na faixa alta (>=R$50, comissao 6%+R$6) e bate com o motor puro", () => {
    const scenario = findTikTokPriceForReceivable({
      costCents: 0,
      desiredNetReceivableCents: 8_000
    });

    const reevaluated = evaluateTikTokPrice({
      priceCents: scenario.priceCents,
      costCents: 0
    });
    expect(reevaluated.netReceivableCents).toBe(scenario.netReceivableCents);
    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(8_000);
    const oneCentLess = evaluateTikTokPrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(8_000);
  });

  it("considera imposto e taxa extra no calculo do recebivel", () => {
    const scenario = findTikTokPriceForReceivable({
      costCents: 0,
      desiredNetReceivableCents: 5_000,
      taxBps: 600,
      extraPercentBps: 200,
      extraFixedCents: 100
    });

    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(5_000);
    const oneCentLess = evaluateTikTokPrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0,
      taxBps: 600,
      extraPercentBps: 200,
      extraFixedCents: 100
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(5_000);
  });

  it("respeita minimumPriceCents quando informado", () => {
    const scenario = findTikTokPriceForReceivable({
      costCents: 0,
      desiredNetReceivableCents: 500,
      minimumPriceCents: 3_000
    });

    expect(scenario.priceCents).toBeGreaterThanOrEqual(3_000);
  });

  it("varre varios alvos representativos nas 3 faixas e sempre confirma minimalidade", () => {
    const targets = [500, 1_500, 4_000, 4_900, 5_000, 6_000, 50_000, 83_000, 84_000, 100_000];
    for (const target of targets) {
      const scenario = findTikTokPriceForReceivable({
        costCents: 0,
        desiredNetReceivableCents: target
      });
      expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(target);
      const oneCentLess = evaluateTikTokPrice({
        priceCents: scenario.priceCents - 1,
        costCents: 0
      });
      expect(oneCentLess.netReceivableCents).toBeLessThan(target);
    }
  });
});
