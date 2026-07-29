import { describe, expect, it } from "vitest";

import {
  TIKTOK_POLICY_VERSION,
  calculateTikTokFees,
  evaluateTikTokPrice,
  findMinimumTikTokPrice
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
