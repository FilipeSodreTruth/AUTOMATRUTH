import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  productFindFirst,
  productFindUnique,
  competitorSetUpsert,
  selectionUpsert,
  selectionFindMany,
  transaction
} = vi.hoisted(() => ({
  productFindFirst: vi.fn(),
  productFindUnique: vi.fn(),
  competitorSetUpsert: vi.fn(),
  selectionUpsert: vi.fn(),
  selectionFindMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findFirst: productFindFirst, findUnique: productFindUnique },
    productMlCompetitorSet: { upsert: competitorSetUpsert },
    productMlCompetitorSelection: { upsert: selectionUpsert, findMany: selectionFindMany },
    $transaction: transaction
  }
}));

import {
  fingerprintPricingIdentity,
  getActiveCompetitorSelections,
  resolvePricingRoot,
  upsertCuratedCompetitorSelections
} from "@/lib/pricing-competitor-set";

beforeEach(() => {
  productFindFirst.mockReset();
  productFindUnique.mockReset();
  competitorSetUpsert.mockReset();
  selectionUpsert.mockReset();
  selectionFindMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (callback) => callback({
    productReview: { findUnique: productFindUnique },
    productMlCompetitorSet: { upsert: competitorSetUpsert },
    productMlCompetitorSelection: { upsert: selectionUpsert }
  }));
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
      where: { projectId: "p1", sku: "PAI", relationType: { not: "variation" } }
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

  it("fingerprint normaliza a identidade em JSON estavel", () => {
    expect(fingerprintPricingIdentity({
      sku: "  SKU-01 ",
      gtin: " 7890000000000 ",
      brand: " Marca X ",
      originalName: "  Produto   Azul ",
      parentSku: null,
      relationType: " Variation "
    } as any)).toBe("{\"sku\":\"sku-01\",\"gtin\":\"7890000000000\",\"brand\":\"marca x\",\"originalName\":\"produto azul\",\"parentSku\":null,\"relationType\":\"variation\"}");
  });

  it("reenvio do mesmo MLB atualiza a selecao sem duplicar", async () => {
    productFindUnique.mockResolvedValue({
      id: "parent",
      projectId: "p1",
      sku: "PAI",
      gtin: null,
      brand: "Marca",
      originalName: "Produto",
      parentSku: null,
      relationType: null
    });
    competitorSetUpsert.mockResolvedValue({ id: "set-1" });
    selectionUpsert.mockResolvedValue({ id: "s1", mlItemId: "MLB10", lastCapturedPrice: 159.9 });

    await expect(upsertCuratedCompetitorSelections({
      rootProductId: "parent",
      actor: { id: "u1", email: "a@b" },
      selections: [{ mlItemId: "MLB10", permalink: "https://ml/item", title: "Produto", price: 159.9 }]
    })).resolves.toEqual([{ id: "s1", mlItemId: "MLB10", lastCapturedPrice: 159.9 }]);

    expect(selectionUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { competitorSetId_mlItemId: { competitorSetId: "set-1", mlItemId: "MLB10" } }
    }));
  });

  it("nao persiste conjunto diretamente para uma variacao", async () => {
    productFindUnique.mockResolvedValue({
      id: "child",
      projectId: "p1",
      sku: "AZUL",
      gtin: null,
      brand: "Marca",
      originalName: "Produto azul",
      parentSku: "PAI",
      relationType: "variation"
    });

    await expect(upsertCuratedCompetitorSelections({
      rootProductId: "child",
      actor: { id: "u1", email: "a@b" },
      selections: [{ mlItemId: "MLB10", permalink: "https://ml/item" }]
    })).rejects.toThrow("Conjunto de concorrentes deve pertencer ao produto pai.");

    expect(competitorSetUpsert).not.toHaveBeenCalled();
    expect(selectionUpsert).not.toHaveBeenCalled();
  });

  it("exclui precos historicos quando a captura falhou ou a identidade divergiu", async () => {
    selectionFindMany.mockResolvedValue([
      { id: "s1", mlItemId: "MLB1", isActive: true, lastCapturedPrice: 100, lastCaptureStatus: "updated" },
      { id: "s2", mlItemId: "MLB2", isActive: true, lastCapturedPrice: 110, lastCaptureStatus: "captured" },
      { id: "s3", mlItemId: "MLB3", isActive: true, lastCapturedPrice: 120, lastCaptureStatus: "capture_failed" },
      { id: "s4", mlItemId: "MLB4", isActive: true, lastCapturedPrice: 130, lastCaptureStatus: "identity_mismatch" },
      { id: "s5", mlItemId: "MLB5", isActive: false, lastCapturedPrice: 140, lastCaptureStatus: "updated" },
      { id: "s6", mlItemId: "MLB6", isActive: true, lastCapturedPrice: null, lastCaptureStatus: "unavailable" }
    ]);

    await expect(getActiveCompetitorSelections("parent")).resolves.toEqual([
      expect.objectContaining({ mlItemId: "MLB1", lastCapturedPrice: 100 }),
      expect.objectContaining({ mlItemId: "MLB2", lastCapturedPrice: 110 })
    ]);

    expect(selectionFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        competitorSet: { rootProductReviewId: "parent", status: { not: "stale" } },
        isActive: true,
        lastCapturedPrice: { not: null },
        lastCaptureStatus: { in: ["updated", "captured"] }
      }
    }));
  });
});
