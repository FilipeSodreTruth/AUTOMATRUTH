import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { projectFindUnique, pricingProductResultFindMany } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  pricingProductResultFindMany: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    pricingProductResult: { findMany: pricingProductResultFindMany }
  }
}));

import { GET } from "@/app/api/projects/[id]/pricing-sheet/route";
import * as pricingSheetRoute from "@/app/api/projects/[id]/pricing-sheet/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { latestResultsForMarketplace } from "@/lib/pricing-sheet-results";
import { getSessionUser } from "@/lib/session";

describe("GET /api/projects/[id]/pricing-sheet", () => {
  it("exporta o custo atual do cadastro mantendo o preco e o historico da rodada", async () => {
    const saved = { id: "r1", productReviewId: "p1", sku: "SKU-1", productName: "Produto",
      suggestedPrice: 100, createdAt: new Date(), cost: 10, marketplaceFeeAmount: 12,
      fixedFeeAmount: 0, shippingCostAmount: 8, taxPercent: 7, extraFixedFee: 1,
      desiredMarginPercent: null, scenarios: [], marketplacePriceApprovals: [],
      productReview: { cost: 28.25 } };
    pricingProductResultFindMany.mockImplementation(async query => {
      if (query.select) return query.where.pricingRun.marketplace === "mercado_livre" ? [saved] : [];
      return [saved];
    });
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: "p1" }) });
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await response.arrayBuffer());
    const sheet = workbook.getWorksheet("Mercado Livre")!;
    expect(sheet.getCell("E4").value).toBe(28.25);
    expect(saved.cost).toBe(10);
  });

  beforeEach(() => {
    pricingProductResultFindMany.mockReset();
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "operador" } as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue({ id: "p1", name: "Projeto" });
    pricingProductResultFindMany.mockResolvedValue([]);
  });

  it("expoe somente campos aceitos pelo contrato de Route Handler", () => {
    expect(Object.keys(pricingSheetRoute).sort()).toEqual(["GET", "dynamic"]);
  });

  it("gera as tres abas aprovadas + instrucoes e 21 colunas no Mercado Livre", async () => {
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: "p1" }) });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Mercado Livre", "Shopee", "TikTok Shop", "Como preencher"]);
    expect(workbook.getWorksheet("Mercado Livre")?.columnCount).toBe(41);
  });

  it("pagina o historico leve antes de carregar os cenarios dos escolhidos", async () => {
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: "p1" }) });

    expect(response.status).toBe(200);
    expect(pricingProductResultFindMany).toHaveBeenCalledTimes(3);
    for (const [query] of pricingProductResultFindMany.mock.calls) {
      expect(query).toMatchObject({
        take: 500,
        select: { id: true, productReviewId: true, sku: true, productName: true, suggestedPrice: true, createdAt: true }
      });
      expect(query).not.toHaveProperty("include");
    }
  });

  it("continua nas paginas antigas para recuperar o ultimo preco valido", async () => {
    const at = new Date("2026-08-26T12:00:00Z");
    const failures = Array.from({ length: 500 }, (_, index) => ({
      id: `falha-${index}`,
      productReviewId: "produto-1",
      sku: "SKU-1",
      productName: "Produto 1",
      suggestedPrice: null,
      createdAt: at
    }));
    const success = { ...failures[0], id: "sucesso-antigo", suggestedPrice: 123 };
    const neverSucceeded = {
      id: "produto-2-falha",
      productReviewId: "produto-2",
      sku: "SKU-2",
      productName: "Produto 2",
      suggestedPrice: null,
      createdAt: at
    };
    pricingProductResultFindMany
      .mockResolvedValueOnce(failures)
      .mockResolvedValueOnce([success, neverSucceeded])
      .mockResolvedValueOnce([
        { ...success, marketplacePriceApprovals: [] },
        { ...neverSucceeded, marketplacePriceApprovals: [] }
      ]);

    const results = await latestResultsForMarketplace("p1", "mercado_livre");

    expect(pricingProductResultFindMany.mock.calls[1][0]).toMatchObject({
      cursor: { id: "falha-499" }, skip: 1, take: 500
    });
    expect(pricingProductResultFindMany.mock.calls[2][0]).toMatchObject({
      where: { id: { in: ["sucesso-antigo", "produto-2-falha"] } },
      include: { scenarios: true, pricingRun: { select: { sellerType: true } } }
    });
    expect(results.map((result: { id: string }) => result.id)).toEqual(["sucesso-antigo", "produto-2-falha"]);
  });
});
