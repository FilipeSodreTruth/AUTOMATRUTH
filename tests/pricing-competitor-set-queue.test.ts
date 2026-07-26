import { describe, expect, it } from "vitest";

import {
  needsCompetitorReview,
  type PricingCompetitorProductSummary
} from "@/components/PricingCompetitorSetQueue";

function summary(
  overrides: Omit<Partial<PricingCompetitorProductSummary>, "competitorSet"> & {
    competitorSet?: Partial<PricingCompetitorProductSummary["competitorSet"]>;
  } = {}
): PricingCompetitorProductSummary {
  return {
    productId: "product-1",
    productName: "Produto",
    hasSuccessfulRefresh: true,
    ...overrides,
    competitorSet: {
      rootProductId: "product-1",
      rootProductName: "Produto",
      status: "active",
      lastRefreshedAt: "2026-07-25T12:00:00.000Z",
      activeCount: 2,
      capturedAverage: 150,
      selections: [],
      ...overrides.competitorSet
    }
  };
}

describe("needsCompetitorReview", () => {
  it.each([
    ["sem selecao ativa", summary({ competitorSet: { activeCount: 0 } })],
    ["conjunto stale", summary({ competitorSet: { status: "stale" } })],
    ["sem refresh bem-sucedido", summary({ hasSuccessfulRefresh: false })]
  ])("inclui produto %s", (_label, product) => {
    expect(needsCompetitorReview(product)).toBe(true);
  });

  it("omite produto ativo com refresh bem-sucedido", () => {
    expect(needsCompetitorReview(summary())).toBe(false);
  });
});
