import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ canAccessProject: vi.fn(() => true) }));

const {
  projectFindUnique,
  productReviewFindMany,
  productReviewUpdate,
  pricingRunCreate,
  pricingRunUpdate,
  pricingProductResultCreate
} = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  productReviewFindMany: vi.fn(),
  productReviewUpdate: vi.fn(),
  pricingRunCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  pricingProductResultCreate: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productReview: { findMany: productReviewFindMany, update: productReviewUpdate },
    pricingRun: { create: pricingRunCreate, update: pricingRunUpdate },
    pricingProductResult: { create: pricingProductResultCreate }
  }
}));

const { getActiveCompetitorSelections } = vi.hoisted(() => ({ getActiveCompetitorSelections: vi.fn() }));
vi.mock("@/lib/pricing-competitor-set", () => ({ getActiveCompetitorSelections }));

const { getMlConnectionStatus, meliFetch, meliFetchCached } = vi.hoisted(() => ({
  getMlConnectionStatus: vi.fn(),
  meliFetch: vi.fn(),
  meliFetchCached: vi.fn()
}));
vi.mock("@/lib/meli-client", () => ({ getMlConnectionStatus, meliFetch, meliFetchCached }));

import { POST } from "@/app/api/projects/[id]/generate-ml-prices/route";
import { getSessionUser } from "@/lib/session";

describe("POST /api/projects/[id]/generate-ml-prices com engine real", () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset();
    projectFindUnique.mockReset();
    productReviewFindMany.mockReset();
    productReviewUpdate.mockReset();
    pricingRunCreate.mockReset();
    pricingRunUpdate.mockReset();
    pricingProductResultCreate.mockReset();
    getActiveCompetitorSelections.mockReset();
    getMlConnectionStatus.mockReset();
    meliFetch.mockReset();
    meliFetchCached.mockReset();

    vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "operador", email: "op@exemplo" } as any);
    projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1", name: "Projeto X" });
    productReviewFindMany.mockResolvedValue([{
      id: "pr1",
      sku: "SKU1",
      gtin: null,
      originalName: "Produto 1",
      price: 100,
      rawSpreadsheetData: JSON.stringify({ Custo: 50 }),
      candidates: []
    }]);
    getActiveCompetitorSelections.mockResolvedValue([{
      id: "selection-real-1",
      mlItemId: "MLB123",
      sellerId: "seller-1",
      title: "Concorrente escolhido",
      permalink: "https://produto.mercadolivre.com.br/MLB-123",
      imageUrl: null,
      lastCapturedPrice: 100,
      lastCapturedAt: new Date("2026-07-25T12:00:00.000Z"),
      lastCaptureStatus: "updated"
    }]);
    getMlConnectionStatus.mockResolvedValue({ connected: true });
    meliFetch.mockResolvedValue({ ok: true, status: 200, body: { results: [] } });
    meliFetchCached.mockImplementation(async (url: string) => {
      if (url.includes("domain_discovery")) {
        return { ok: true, status: 200, body: [{ category_id: "CAT1", category_name: "Categoria" }] };
      }
      return {
        ok: true,
        status: 200,
        body: [{
          listing_type_id: "gold_special",
          sale_fee_amount: 12,
          sale_fee_details: { percentage_fee: 12, fixed_fee: 0 }
        }]
      };
    });
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});
  });

  it("persiste o id da selecao curada devolvido pelo engine real no snapshot da rodada", async () => {
    await POST(
      new Request("http://localhost/api/projects/proj1/generate-ml-prices", { method: "POST", body: "{}" }),
      { params: Promise.resolve({ id: "proj1" }) }
    );

    const snapshots = pricingProductResultCreate.mock.calls[0][0].data.competitors.create;
    expect(snapshots).toEqual([
      expect.objectContaining({
        competitorSelectionId: "selection-real-1",
        mlItemId: "MLB123",
        price: 100
      })
    ]);
    const scenarios = pricingProductResultCreate.mock.calls[0][0].data.scenarios.create;
    expect(scenarios).toHaveLength(2);
    expect(scenarios.map((scenario: any) => scenario.listingTypeId).sort()).toEqual(["gold_pro", "gold_special"]);
  });
});
