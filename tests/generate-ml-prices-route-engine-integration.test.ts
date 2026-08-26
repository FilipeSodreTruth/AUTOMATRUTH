import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (user: any) => user?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn(async () => true) }));

const {
  projectFindUnique,
  productReviewFindMany,
  productReviewUpdate,
  pricingRunCreate,
  pricingRunUpdate,
  pricingProductResultCreate,
  pricingProductResultFindFirst,
  pricingListingScenarioFindMany,
  transaction
} = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  productReviewFindMany: vi.fn(),
  productReviewUpdate: vi.fn(),
  pricingRunCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  pricingProductResultCreate: vi.fn(),
  pricingProductResultFindFirst: vi.fn(),
  pricingListingScenarioFindMany: vi.fn(),
  transaction: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productReview: { findMany: productReviewFindMany, update: productReviewUpdate },
    pricingRun: { create: pricingRunCreate, update: pricingRunUpdate },
    pricingProductResult: { create: pricingProductResultCreate, findFirst: pricingProductResultFindFirst },
    pricingListingScenario: { findMany: pricingListingScenarioFindMany },
    $transaction: transaction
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
import { clearOfficialMlQuoteCache } from "@/lib/ml-official-pricing-quote";

// A rodada roda em segundo plano - o POST devolve o runId antes do
// processamento terminar, entao os testes esperam o pricingRun.update final
// (status completed/completed_with_errors) antes de checar efeitos colaterais.
async function waitForRunCompletion() {
  await vi.waitFor(() => {
    const finished = pricingRunUpdate.mock.calls.some(([args]) =>
      /^completed/.test(args?.data?.status ?? "")
    );
    if (!finished) throw new Error("rodada ainda nao terminou");
  });
}

describe("POST /api/projects/[id]/generate-ml-prices com engine real", () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset();
    projectFindUnique.mockReset();
    productReviewFindMany.mockReset();
    productReviewUpdate.mockReset();
    pricingRunCreate.mockReset();
    pricingRunUpdate.mockReset();
    pricingProductResultCreate.mockReset();
    pricingProductResultFindFirst.mockReset();
    pricingProductResultFindFirst.mockResolvedValue(null);
    pricingListingScenarioFindMany.mockReset();
    pricingListingScenarioFindMany.mockResolvedValue([]);
    transaction.mockReset();
    transaction.mockImplementation(async (callback) => callback({
      pricingProductResult: { create: pricingProductResultCreate },
      productReview: { update: productReviewUpdate }
    }));
    getActiveCompetitorSelections.mockReset();
    getMlConnectionStatus.mockReset();
    meliFetch.mockReset();
    meliFetchCached.mockReset();
    vi.stubEnv("ML_QUOTE_USER_ID", "123456");
    clearOfficialMlQuoteCache();

    vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "operador", email: "op@exemplo" } as any);
    projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1", name: "Projeto X" });
    productReviewFindMany.mockResolvedValue([{
      id: "pr1",
      sku: "SKU1",
      gtin: null,
      originalName: "Produto 1",
      price: 100,
      rawSpreadsheetData: JSON.stringify({
        Custo: 50,
        Altura: 10,
        Largura: 20,
        Comprimento: 30,
        PesoBruto: 0.5
      }),
      pricingListingTypeId: null,
      decisions: [{
        candidate: {
          mlItemId: "MLB-CONFIRMED",
          mlProductId: null
        }
      }]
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
    meliFetch.mockImplementation(async (path: string, options?: { query?: Record<string, unknown> }) => {
      if (path === "/items/MLB-CONFIRMED") {
        return {
          ok: true,
          status: 200,
          body: { id: "MLB-CONFIRMED", category_id: "MLB123" }
        };
      }
      if (path.includes("shipping_options/free")) {
        return {
          ok: true,
          status: 200,
          body: {
            coverage: {
              all_country: {
                billable_weight: 500,
                list_cost: 20,
                discount: {
                  rate: options?.query?.free_shipping ? 50 : 0,
                  type: options?.query?.free_shipping ? "optional" : "none",
                  promoted_amount: options?.query?.free_shipping ? 10 : null
                }
              }
            }
          }
        };
      }
      if (path.includes("listing_prices")) {
        const listingTypeId = options?.query?.listing_type_id;
        return {
          ok: true,
          status: 200,
          body: [{
            listing_type_id: listingTypeId,
            sale_fee_amount: listingTypeId === "gold_pro" ? 16 : 12,
            sale_fee_details: {
              percentage_fee: listingTypeId === "gold_pro" ? 16 : 12,
              fixed_fee: 0
            }
          }]
        };
      }
      return { ok: true, status: 200, body: { results: [] } };
    });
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
      new Request("http://localhost/api/projects/proj1/generate-ml-prices", {
        method: "POST",
        body: JSON.stringify({ productReviewIds: ["pr1"] })
      }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    await waitForRunCompletion();

    const snapshots = pricingProductResultCreate.mock.calls[0][0].data.competitors.create;
    expect(snapshots).toEqual([
      expect.objectContaining({
        competitorSelectionId: "selection-real-1",
        mlItemId: "MLB123",
        price: 100
      })
    ]);
    const scenarios = pricingProductResultCreate.mock.calls[0][0].data.scenarios.create;
    expect(scenarios.map((scenario: any) => [scenario.listingTypeId, scenario.buyerShippingStatus])).toEqual([
      ["gold_special", "paid_by_buyer"],
      ["gold_special", "free"],
      ["gold_pro", "paid_by_buyer"],
      ["gold_pro", "free"]
    ]);
    expect(scenarios.every((scenario: any) => scenario.quoteConfidence === "official")).toBe(true);
    expect(scenarios.every((scenario: any) => scenario.quoteSource === "official_api")).toBe(true);
    expect(pricingProductResultCreate.mock.calls[0][0].data).toMatchObject({
      status: "ok",
      error: null,
      listingTypeId: "gold_pro",
      buyerFreeShipping: false,
      rawMarketplaceFee: expect.stringContaining('"listingTypeId":"gold_pro"')
    });
  });
});
