import { describe, expect, it } from "vitest";

import {
  needsCompetitorReview,
  prioritizeCompetitorProducts,
  updateCompetitorProduct,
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
      version: "2026-07-25T12:00:00.000Z",
      hasSuccessfulRefresh: true,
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

  it("remove da fila o produto atualizado apos uma selecao bem-sucedida", () => {
    const pending = summary({
      hasSuccessfulRefresh: false,
      competitorSet: {
        activeCount: 0,
        hasSuccessfulRefresh: false,
        version: null
      }
    });
    const selectedSet = {
      ...pending.competitorSet,
      activeCount: 1,
      hasSuccessfulRefresh: true,
      version: "2026-07-25T12:01:00.000Z"
    };

    const [updated] = updateCompetitorProduct([pending], pending.productId, selectedSet);

    expect(updated.competitorSet).toBe(selectedSet);
    expect(needsCompetitorReview(updated)).toBe(false);
  });

  it("prioriza pendentes sem desmontar o painel persistente dos conjuntos saudaveis", () => {
    const healthy = summary({ productId: "healthy", productName: "Saudavel" });
    const pending = summary({
      productId: "pending",
      productName: "Pendente",
      competitorSet: { status: "refreshing" }
    });

    expect(prioritizeCompetitorProducts([healthy, pending]).map((product) => product.productId))
      .toEqual(["pending", "healthy"]);
  });
});
