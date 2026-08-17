import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isCliente: (u: any) => u?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  projectFindUnique,
  configFindUnique,
  productFindMany,
  pricingRunCreate,
  pricingRunUpdate,
  pricingProductResultCreate,
  transaction
} = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  configFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  pricingRunCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  pricingProductResultCreate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectMarketplaceConfig: { findUnique: configFindUnique },
    productReview: { findMany: productFindMany },
    pricingRun: {
      create: pricingRunCreate,
      update: pricingRunUpdate
    },
    pricingProductResult: { create: pricingProductResultCreate },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/projects/[id]/generate-shopee-prices/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { SHOPEE_POLICY_VERSION } from "@/lib/shopee-pricing";

const user = { id: "u1", role: "operador", email: "op@exemplo.com" };
const project = { id: "proj1", ownerId: "u1", name: "Shopee" };
const parent = {
  id: "parent1",
  sku: "SKU-PAI",
  originalName: "Produto pai",
  price: 100,
  rawSpreadsheetData: JSON.stringify({
    Custo: "50,00",
    tokenPrivado: "nao-persistir"
  })
};
const withoutCost = {
  id: "parent2",
  sku: "SEM-CUSTO",
  originalName: "Produto sem custo",
  price: 80,
  rawSpreadsheetData: JSON.stringify({ Custo: "" })
};

function request(body: Record<string, unknown> = {}) {
  return new Request(
    "http://localhost/api/projects/proj1/generate-shopee-prices",
    { method: "POST", body: JSON.stringify({ productReviewIds: ["parent1"], ...body }) }
  );
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  projectFindUnique.mockReset();
  configFindUnique.mockReset();
  productFindMany.mockReset();
  pricingRunCreate.mockReset();
  pricingRunUpdate.mockReset();
  pricingProductResultCreate.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (callback) => callback({
    pricingProductResult: { create: pricingProductResultCreate }
  }));
});

describe("POST /api/projects/[id]/generate-shopee-prices", () => {
  it("sem autorizacao nao cria rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(response.status).toBe(401);
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("conta cliente recebe 403 antes de qualquer efeito colateral", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...user, role: "cliente" } as never);
    projectFindUnique.mockResolvedValue(project);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: "Recurso indisponível para contas cliente."
    });
    expect(projectFindUnique).not.toHaveBeenCalled();
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("nega projeto sem acesso antes de criar rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    projectFindUnique.mockResolvedValue(project);

    const response = await POST(request(), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(response.status).toBe(404);
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("rejeita parametros financeiros invalidos sem criar rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);

    const response = await POST(request({
      marginPercent: "vinte",
      taxPercent: 5
    }), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(response.status).toBe(400);
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("sem productReviewIds retorna 400 sem criar rodada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);

    const response = await POST(request({ productReviewIds: undefined }), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(response.status).toBe(400);
    expect(pricingRunCreate).not.toHaveBeenCalled();
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("filtra a busca de produtos pelos productReviewIds selecionados", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue(null);
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "res1" });
    pricingRunUpdate.mockResolvedValue({});

    await POST(request({ marginPercent: 20, taxPercent: 0, productReviewIds: ["parent1", "parent2"] }), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(productFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: ["parent1", "parent2"] } })
    }));
  });

  it("consulta somente pais, pula sem custo e persiste a rodada Shopee", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue({
      projectId: "proj1",
      marketplace: "shopee",
      sellerType: "cpf_over_450"
    });
    productFindMany.mockResolvedValue([parent, withoutCost]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(request({
      marginPercent: 20,
      taxPercent: 5,
      extraPercent: 1.5,
      extraFixedFee: 2,
      sellerType: "cnpj"
    }), {
      params: Promise.resolve({ id: "proj1" })
    });
    const payload = await response.json();

    expect(productFindMany).toHaveBeenCalledWith({
      where: {
        projectId: "proj1",
        id: { in: ["parent1"] },
        OR: [
          { relationType: null },
          { relationType: { not: "variation" } }
        ],
        status: { not: "prohibited" }
      },
      select: {
        id: true,
        sku: true,
        originalName: true,
        price: true,
        rawSpreadsheetData: true
      }
    });
    expect(pricingRunCreate).toHaveBeenCalledWith({
      data: {
        name: "Projeto Shopee",
        userId: "u1",
        projectId: "proj1",
        marketplace: "shopee",
        policyVersion: SHOPEE_POLICY_VERSION,
        sellerType: "cpf_over_450",
        totalRows: 2,
        status: "processing"
      }
    });
    expect(pricingProductResultCreate).toHaveBeenCalledTimes(2);
    expect(pricingProductResultCreate).toHaveBeenCalledWith({
      data: {
        pricingRunId: "run1",
        productReviewId: "parent2",
        sku: "SEM-CUSTO",
        productName: "Produto sem custo",
        cost: null,
        currentPrice: 80,
        error: "Sem custo valido. Defina o custo no card do produto, na tela do produto ou no Bling.",
        status: "error"
      }
    });
    expect(pricingProductResultCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        pricingRunId: "run1",
        productReviewId: "parent1",
        sku: "SKU-PAI",
        productName: "Produto pai",
        cost: 50,
        currentPrice: 100,
        suggestedPrice: 126.03,
        marketplaceFeePercent: 14,
        marketplaceFeeAmount: 17.64,
        fixedFeeAmount: 20,
        taxPercent: 5,
        extraPercent: 1.5,
        extraFixedFee: 2,
        desiredMarginPercent: 20,
        rawInput: JSON.stringify({
          cost: 50,
          currentPrice: 100,
          mode: "margin",
          taxPercent: 5,
          extraPercent: 1.5,
          extraFixedFee: 2
        }),
        rawMarketplaceFee: expect.any(String),
        status: "ok"
      })
    });
    const persisted = pricingProductResultCreate.mock.calls[1][0].data;
    expect(JSON.parse(persisted.rawMarketplaceFee)).toEqual({
      percentBps: 1400,
      percentFeeCents: 1764,
      fixedFeeCents: 2000,
      cpfExtraCents: 300,
      totalFeeCents: 4064,
      pixSubsidyBps: 500
    });
    expect(persisted.rawInput).not.toContain("tokenPrivado");
    expect(payload).toEqual({
      ok: true,
      total: 2,
      priced: 1,
      skipped: 1,
      failed: 0,
      runId: "run1"
    });
    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: {
        status: "completed",
        okRows: 1,
        errorRows: 0
      }
    });
  });

  it("mantem a contagem de precificados quando outro pai falha no calculo", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue({
      projectId: "proj1",
      marketplace: "shopee",
      sellerType: "cnpj"
    });
    productFindMany.mockResolvedValue([
      parent,
      {
        ...parent,
        id: "parent-inviavel",
        sku: "INVIAVEL",
        rawSpreadsheetData: JSON.stringify({ Custo: 2_000_000 })
      }
    ]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(request({
      marginPercent: 20,
      taxPercent: 0
    }), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(await response.json()).toEqual({
      ok: true,
      total: 2,
      priced: 1,
      skipped: 0,
      failed: 1,
      runId: "run1"
    });
    expect(pricingRunUpdate).toHaveBeenCalledWith({
      where: { id: "run1" },
      data: {
        status: "completed_with_errors",
        okRows: 1,
        errorRows: 1
      }
    });
    consoleError.mockRestore();
  });

  it("persiste custo e percentuais normalizados pelos inteiros usados no calculo", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue({
      projectId: "proj1",
      marketplace: "shopee",
      sellerType: "cnpj"
    });
    productFindMany.mockResolvedValue([{
      ...parent,
      price: 4.876,
      rawSpreadsheetData: JSON.stringify({ Custo: 1.006 })
    }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    await POST(request({
      marginPercent: 1.236,
      taxPercent: 2.345,
      extraPercent: 3.456,
      extraFixedFee: 0.105
    }), {
      params: Promise.resolve({ id: "proj1" })
    });

    expect(pricingProductResultCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        cost: 1.01,
        currentPrice: 4.88,
        suggestedPrice: 4.92,
        marketplaceFeePercent: 20,
        marketplaceFeeAmount: 0.98,
        fixedFeeAmount: 2.46,
        taxPercent: 2.35,
        extraPercent: 3.46,
        extraFixedFee: 0.11,
        desiredMarginPercent: 1.24,
        rawInput: JSON.stringify({
          cost: 1.01,
          currentPrice: 4.88,
          mode: "margin",
          taxPercent: 2.35,
          extraPercent: 3.46,
          extraFixedFee: 0.11
        })
      })
    });
  });

  it("modo manual: valor informado e recebivel desejado - preco resolvido cobre taxas por cima, nao usa o valor como preco final", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue({ sellerType: "cnpj" });
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(
      request({ mode: "manual", manualPrices: { parent1: 79.9 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );

    expect(response.status).toBe(200);
    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ suggestedPrice: 116.16, desiredMarginPercent: null })
      })
    );
  });

  it("modo manual sem preco informado grava erro claro, sem chamar o motor de precificacao", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue({ sellerType: "cnpj" });
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(
      request({ mode: "manual", manualPrices: {}, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );

    expect(response.status).toBe(200);
    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "parent1",
          error: "Valor desejado não informado para este produto.",
          status: "error"
        })
      })
    );
  });

  it("modo manual: valor liquido desejado inalcancavel grava erro claro, produto nao some silenciosamente", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue({ sellerType: "cnpj" });
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    // Valor liquido desejado proximo do teto de MAX_MARKETPLACE_PRICE_CENTS
    // (R$ 1.000.000,00) - somado as taxas, o preco necessario estoura o
    // teto e findShopeePriceForReceivable lanca RangeError.
    const response = await POST(
      request({ mode: "manual", manualPrices: { parent1: 999999.99 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      total: 1,
      priced: 0,
      skipped: 0,
      failed: 1,
      runId: "run1"
    });
    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          pricingRunId: "run1",
          productReviewId: "parent1",
          sku: "SKU-PAI",
          productName: "Produto pai",
          error: "Não foi possível atingir o valor líquido desejado para este produto.",
          status: "error"
        })
      })
    );
  });

  it("modo manual: produto sem custo NAO e mais bloqueado, desde que tenha preco manual valido", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue({ sellerType: "cnpj" });
    productFindMany.mockResolvedValue([withoutCost]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(
      request({ mode: "manual", manualPrices: { parent2: 79.9 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    const payload = await response.json();

    expect(payload).toEqual({
      ok: true,
      total: 1,
      priced: 1,
      skipped: 0,
      failed: 0,
      runId: "run1"
    });
    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "parent2",
          cost: null,
          suggestedPrice: 116.16,
          status: "ok"
        })
      })
    );
  });

  it("modo margem: custo ausente continua bloqueando (regressao)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    configFindUnique.mockResolvedValue({ sellerType: "cnpj" });
    productFindMany.mockResolvedValue([withoutCost]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    await POST(
      request({ mode: "margin", marginPercent: 20, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );

    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "parent2",
          error: "Sem custo valido. Defina o custo no card do produto, na tela do produto ou no Bling.",
          status: "error"
        })
      })
    );
  });

  it("modo manual: valor digitado e tratado como recebivel desejado, preco resolvido cobre as taxas por cima", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(
      request({ mode: "manual", manualPrices: { parent1: 44 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );

    expect(response.status).toBe(200);
    const [call] = pricingProductResultCreate.mock.calls.filter(
      ([args]) => args.data.productReviewId === "parent1"
    );
    expect(call[0].data.status).toBe("ok");
    expect(call[0].data.suggestedPrice).toBeGreaterThan(44);
  });
});
