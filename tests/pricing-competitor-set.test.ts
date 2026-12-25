import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  productFindFirst,
  competitorSetFindUnique,
  selectionFindMany,
} = vi.hoisted(() => ({
  productFindFirst: vi.fn(),
  competitorSetFindUnique: vi.fn(),
  selectionFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findFirst: productFindFirst },
    productMlCompetitorSet: {
      findUnique: competitorSetFindUnique
    },
    productMlCompetitorSelection: { findMany: selectionFindMany },
  }
}));

import {
  getActiveCompetitorSelections,
  resolvePricingRoot,
  summarizeCompetitorEligibility,
} from "@/lib/pricing-competitor-set";

beforeEach(() => {
  productFindFirst.mockReset();
  competitorSetFindUnique.mockReset();
  selectionFindMany.mockReset();
  competitorSetFindUnique.mockResolvedValue({
    id: "set-1",
    status: "active",
    refreshFlowId: "flow-current"
  });
});

describe("pricing competitor sets", () => {
  it("variacao resolve o conjunto do pai no mesmo projeto", async () => {
    productFindFirst.mockResolvedValue({ id: "parent", projectId: "p1", sku: "PAI" });

    await expect(resolvePricingRoot({
      id: "child",
      projectId: "p1",
      sku: "AZUL",
      parentSku: "PAI",
      relationType: "variation"
    } as any)).resolves.toMatchObject({ id: "parent" });

    expect(productFindFirst).toHaveBeenCalledWith({
      where: {
        projectId: "p1",
        sku: "PAI",
        OR: [
          { relationType: null },
          { relationType: { not: "variation" } }
        ]
      }
    });
  });

  it("variacao sem pai no projeto falha em vez de usar outro produto", async () => {
    productFindFirst.mockResolvedValue(null);

    await expect(resolvePricingRoot({
      id: "child",
      projectId: "p1",
      sku: "AZUL",
      parentSku: "PAI",
      relationType: "variation"
    } as any)).rejects.toThrow("Produto pai da variacao nao encontrado.");
  });

  it("variacao sem projeto e rejeitada sem consultar outro projeto", async () => {
    await expect(resolvePricingRoot({
      id: "child",
      projectId: null,
      sku: "AZUL",
      parentSku: "PAI",
      relationType: "variation"
    } as any)).rejects.toThrow("Produto pai da variacao nao encontrado.");

    expect(productFindFirst).not.toHaveBeenCalled();
  });

  it("variacao sem SKU do pai e rejeitada sem consultar o banco", async () => {
    await expect(resolvePricingRoot({
      id: "child",
      projectId: "p1",
      sku: "AZUL",
      parentSku: "   ",
      relationType: "variation"
    } as any)).rejects.toThrow("Produto pai da variacao nao encontrado.");

    expect(productFindFirst).not.toHaveBeenCalled();
  });

  it("exclui precos historicos quando a captura falhou ou a identidade divergiu", async () => {
    selectionFindMany.mockResolvedValue([
      { id: "s1", mlItemId: "MLB1", isActive: true, lastCapturedPrice: 100, lastCaptureStatus: "updated", lastRefreshFlowId: "flow-current" },
      { id: "s2", mlItemId: "MLB2", isActive: true, lastCapturedPrice: 110, lastCaptureStatus: "captured", lastRefreshFlowId: "flow-current" },
      { id: "s3", mlItemId: "MLB3", isActive: true, lastCapturedPrice: 120, lastCaptureStatus: "capture_failed", lastRefreshFlowId: "flow-current" },
      { id: "s4", mlItemId: "MLB4", isActive: true, lastCapturedPrice: 130, lastCaptureStatus: "updated", lastRefreshFlowId: "flow-old" },
      { id: "s5", mlItemId: "MLB5", isActive: false, lastCapturedPrice: 140, lastCaptureStatus: "updated", lastRefreshFlowId: "flow-current" },
      { id: "s6", mlItemId: "MLB6", isActive: true, lastCapturedPrice: null, lastCaptureStatus: "unavailable", lastRefreshFlowId: "flow-current" }
    ]);

    await expect(getActiveCompetitorSelections("parent")).resolves.toEqual([
      expect.objectContaining({ mlItemId: "MLB1", lastCapturedPrice: 100 })
    ]);

    expect(selectionFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        competitorSetId: "set-1",
        isActive: true,
        lastCapturedPrice: { not: null },
        lastCaptureStatus: "updated",
        lastRefreshFlowId: "flow-current"
      }
    }));
  });

  it("nao reutiliza nenhum preco enquanto um refresh novo esta incompleto", async () => {
    competitorSetFindUnique.mockResolvedValue({
      id: "set-1",
      status: "refreshing",
      refreshFlowId: "flow-new"
    });

    await expect(getActiveCompetitorSelections("parent")).resolves.toEqual([]);
    expect(selectionFindMany).not.toHaveBeenCalled();
  });

  it("agrega somente selecoes atualizadas no mesmo fluxo concluido", () => {
    const selections = [
      { id: "new", isActive: true, lastCapturedPrice: 125, lastCaptureStatus: "updated", lastRefreshFlowId: "flow-new" },
      { id: "old", isActive: true, lastCapturedPrice: 999, lastCaptureStatus: "updated", lastRefreshFlowId: "flow-old" },
      { id: "captured", isActive: true, lastCapturedPrice: 500, lastCaptureStatus: "captured", lastRefreshFlowId: "flow-new" },
      { id: "inactive", isActive: false, lastCapturedPrice: 300, lastCaptureStatus: "updated", lastRefreshFlowId: "flow-new" }
    ];

    expect(summarizeCompetitorEligibility(
      { status: "active", refreshFlowId: "flow-new" },
      selections
    )).toMatchObject({
      hasSuccessfulRefresh: true,
      capturedAverage: 125,
      eligibleSelections: [expect.objectContaining({ id: "new" })]
    });
    expect(summarizeCompetitorEligibility(
      { status: "refreshing", refreshFlowId: "flow-next" },
      selections
    )).toMatchObject({
      hasSuccessfulRefresh: false,
      capturedAverage: null,
      eligibleSelections: []
    });
  });
});
