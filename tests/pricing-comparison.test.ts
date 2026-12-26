import { beforeEach, describe, expect, it, vi } from "vitest";

const { session, project, product, config, latest } = vi.hoisted(() => ({
  session: vi.fn(), project: vi.fn(), product: vi.fn(), config: vi.fn(), latest: vi.fn()
}));
vi.mock("@/lib/session", () => ({ getSessionUser: session, isCliente: (u: { role: string }) => u.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: project }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  productReview: { findFirst: product }, projectMarketplaceConfig: { findUnique: config },
  pricingProductResult: { findFirst: latest }
} }));
import { GET } from "@/app/api/pricing/products/[id]/comparison/route";

const read = () => GET(new Request("http://localhost/"), { params: Promise.resolve({ id: "p1" }) });
const base = {
  status: "ok", error: null, categoryStatus: "confirmed_listing", listingTypeId: "gold_special",
  cost: 44, suggestedPrice: 100, marketplaceFeeAmount: 14, fixedFeeAmount: 4, shippingCostAmount: 18,
  taxPercent: 6, extraFixedFee: 2, extraPercent: 0, desiredMarginPercent: 15, rawMarketplaceFee: null,
  createdAt: new Date("2026-12-24T18:00:00Z"), pricingRun: { sellerType: "cnpj" }
};

describe("comparação de preços internos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.mockResolvedValue({ role: "operador" });
    project.mockResolvedValue({ id: "project" });
    product.mockResolvedValue({ cost: 45, rawSpreadsheetData: null });
    config.mockResolvedValue({ sellerType: "cnpj" });
    latest.mockImplementation(({ where }) => ({
      mercado_livre: base,
      shopee: { ...base, rawMarketplaceFee: '{"totalFeeCents":1900}' },
      tiktok: { ...base, desiredMarginPercent: null }
    }[where.pricingRun.marketplace as string]));
  });

  it("compara a última rodada de cada canal com o mesmo custo atual, sem duplicar tarifa fixa", async () => {
    const response = await read();
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    const data = await response.json();
    expect(product).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ projectId: "project", id: "p1" }) }));
    expect(latest).toHaveBeenCalledTimes(3);
    for (const [query] of latest.mock.calls) {
      expect(query.where).toMatchObject({ productReviewId: "p1", pricingRun: { projectId: "project" } });
      expect(query.orderBy[0]).toEqual({ createdAt: "desc" });
    }
    expect(data.cost).toBe(45);
    expect(data.rows).toMatchObject([
      { market: "mercado_livre", price: 100, profit: 15, margin: 15, target: 15, changed: true },
      { market: "shopee", profit: 10, margin: 10, target: 15 },
      { market: "tiktok", profit: 11, margin: 11, target: null }
    ]);
    expect(JSON.stringify(data)).not.toMatch(/rawMarketplaceFee|rawSpreadsheetData|sellerType/);
  });

  it("sinaliza cálculos ausentes, incompletos e desatualizados", async () => {
    latest.mockResolvedValueOnce({ ...base, shippingCostAmount: null })
      .mockResolvedValueOnce(base).mockResolvedValueOnce(null);
    config.mockResolvedValue({ sellerType: "cpf_over_450" });
    expect((await (await read()).json()).rows).toMatchObject([
      { reason: "Cotação incompleta", profit: null }, { reason: "Tipo de vendedor alterado", margin: null },
      { reason: "Sem cálculo", price: null }
    ]);
  });

  it("não recupera custo removido nem aproveita rodada com erro", async () => {
    product.mockResolvedValue({ cost: null });
    latest.mockResolvedValueOnce({ ...base, status: "error" });
    const { rows } = await (await read()).json();
    expect(rows[0]).toMatchObject({ price: null, reason: "Recalcule o preço" });
    expect(rows[1]).toMatchObject({ price: 100, reason: "Sem custo", margin: null, profit: null });
  });

  it("exige sessão interna e produto do projeto acessível", async () => {
    session.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: "cliente" });
    expect((await read()).status).toBe(401);
    expect((await read()).status).toBe(403);
    project.mockResolvedValueOnce(null);
    expect((await read()).status).toBe(404);
    product.mockResolvedValueOnce(null);
    expect((await read()).status).toBe(404);
    expect(latest).not.toHaveBeenCalled();
  });
});
