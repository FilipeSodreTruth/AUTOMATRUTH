import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isCliente: (u: any) => u?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  projectFindUnique,
  productFindMany,
  pricingRunCreate,
  pricingRunUpdate,
  pricingProductResultCreate,
  transaction
} = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  pricingRunCreate: vi.fn(),
  pricingRunUpdate: vi.fn(),
  pricingProductResultCreate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productReview: { findMany: productFindMany },
    pricingRun: {
      create: pricingRunCreate,
      update: pricingRunUpdate
    },
    pricingProductResult: { create: pricingProductResultCreate },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/projects/[id]/generate-tiktok-prices/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { TIKTOK_POLICY_VERSION } from "@/lib/tiktok-pricing";

const user = { id: "u1", role: "operador", email: "op@exemplo.com" };
const project = { id: "proj1", ownerId: "u1", name: "TikTok" };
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
    "http://localhost/api/projects/proj1/generate-tiktok-prices",
    { method: "POST", body: JSON.stringify({ productReviewIds: ["parent1"], ...body }) }
  );
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  projectFindUnique.mockReset();
  productFindMany.mockReset();
  pricingRunCreate.mockReset();
  pricingRunUpdate.mockReset();
  pricingProductResultCreate.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (callback) => callback({
    pricingProductResult: { create: pricingProductResultCreate }
  }));
});

describe("POST /api/projects/[id]/generate-tiktok-prices", () => {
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

  it("consulta somente pais, registra erro pra produto sem custo e persiste a rodada TikTok", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([parent, withoutCost]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(request({
      marginPercent: 20,
      taxPercent: 5,
      extraPercent: 1.5,
      extraFixedFee: 2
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
        name: "Projeto TikTok",
        userId: "u1",
        projectId: "proj1",
        marketplace: "tiktok",
        policyVersion: TIKTOK_POLICY_VERSION,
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
    const [okCall] = pricingProductResultCreate.mock.calls.filter(
      ([args]) => args.data.productReviewId === "parent1"
    );
    expect(okCall[0].data).toEqual(expect.objectContaining({
      pricingRunId: "run1",
      productReviewId: "parent1",
      sku: "SKU-PAI",
      productName: "Produto pai",
      cost: 50,
      currentPrice: 100,
      taxPercent: 5,
      extraPercent: 1.5,
      extraFixedFee: 2,
      desiredMarginPercent: 20,
      status: "ok"
    }));
    expect(okCall[0].data.rawInput).not.toContain("tokenPrivado");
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

  it("modo manual: valor informado e recebivel desejado - preco resolvido cobre taxas por cima, nao usa o valor como preco final", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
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
        data: expect.objectContaining({ suggestedPrice: 97.62, desiredMarginPercent: null })
      })
    );
  });

  it("modo manual sem preco informado grava erro claro, sem chamar o motor de precificacao", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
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
    productFindMany.mockResolvedValue([parent]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    // Valor liquido desejado proximo do teto de MAX_MARKETPLACE_PRICE_CENTS
    // (R$ 1.000.000,00) - somado as taxas, o preco necessario estoura o
    // teto e findTikTokPriceForReceivable lanca RangeError.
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
          suggestedPrice: 97.62,
          status: "ok"
        })
      })
    );
  });

  it("modo margem: custo ausente continua bloqueando (regressao)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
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
    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "parent1",
          status: "ok"
        })
      })
    );
    const [call] = pricingProductResultCreate.mock.calls.filter(
      ([args]) => args.data.productReviewId === "parent1"
    );
    // O preco resolvido cobre o valor desejado + taxas - tem que ser maior
    // que os 44 digitados (a comissao TikTok minima e 6%+R$6, entao mesmo
    // no melhor caso o preco fica bem acima do recebivel puro).
    expect(call[0].data.suggestedPrice).toBeGreaterThan(44);
  });
});
