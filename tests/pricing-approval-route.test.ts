import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  approvalFindUnique,
  approvalUpdate,
  approvalUpdateMany,
  approvalUpsert,
  configFindUnique,
  productFindMany,
  productUpdate,
  transaction,
  resultFindUnique,
  scenarioFindUnique
} = vi.hoisted(() => ({
  approvalFindUnique: vi.fn(),
  approvalUpdate: vi.fn(),
  approvalUpdateMany: vi.fn(),
  approvalUpsert: vi.fn(),
  configFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  productUpdate: vi.fn(),
  transaction: vi.fn(),
  resultFindUnique: vi.fn(),
  scenarioFindUnique: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    marketplacePriceApproval: {
      findUnique: approvalFindUnique,
      update: approvalUpdate,
      updateMany: approvalUpdateMany,
      upsert: approvalUpsert
    },
    pricingProductResult: { findUnique: resultFindUnique },
    pricingListingScenario: { findUnique: scenarioFindUnique },
    projectMarketplaceConfig: { findUnique: configFindUnique },
    productReview: { findMany: productFindMany },
    $transaction: transaction
  }
}));

const { evaluateMlPriceScenario } = vi.hoisted(() => ({
  evaluateMlPriceScenario: vi.fn()
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ evaluateMlPriceScenario }));

const { evaluateShopeePrice } = vi.hoisted(() => ({
  evaluateShopeePrice: vi.fn()
}));
vi.mock("@/lib/shopee-pricing", () => ({
  evaluateShopeePrice,
  SHOPEE_POLICY_VERSION: "shopee-br-2026-03"
}));

const { evaluateTikTokPrice } = vi.hoisted(() => ({
  evaluateTikTokPrice: vi.fn()
}));
vi.mock("@/lib/tiktok-pricing", () => ({
  evaluateTikTokPrice,
  TIKTOK_POLICY_VERSION: "tiktok-br-2026-07"
}));

import { DELETE } from "@/app/api/pricing/approvals/[id]/route";
import { POST } from "@/app/api/pricing/approvals/route";
import {
  buildMarketplaceApprovalHash,
  deriveMarketplaceApprovalSnapshot,
  loadApprovalState,
  MERCADO_LIVRE_APPROVAL_POLICY_VERSION,
  type ApprovalHashInput
} from "@/lib/marketplace-pricing";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };
const parent = {
  id: "parent-1",
  projectId: "project-1",
  sku: "PAI-1",
  blingProductId: "100",
  relationType: null,
  parentSku: null,
  cost: 50,
  rawSpreadsheetData: JSON.stringify({
    Custo: 50,
    PesoBruto: 0.5,
    Altura: 10,
    Largura: 12,
    Comprimento: 20
  })
};
const variation = {
  id: "variation-1",
  sku: "VAR-1",
  blingProductId: "101"
};
const shopeeResult = {
  id: "result-1",
  productReviewId: "parent-1",
  productReview: parent,
  categoryId: null,
  cost: 50,
  taxPercent: 5,
  extraPercent: 1,
  extraFixedFee: 2,
  shippingCostAmount: 0,
  desiredMarginPercent: 20,
  pricingRun: {
    projectId: "project-1",
    marketplace: "shopee",
    policyVersion: "shopee-br-2026-03",
    sellerType: "cpf_over_450",
    sellerReputation: null,
    project
  }
};
const mlResult = {
  ...shopeeResult,
  categoryId: "MLB123",
  categoryStatus: "confirmed_listing",
  categoryRevision: 2,
  categoryConfirmedAt: new Date("2026-07-27T10:00:00.000Z"),
  taxPercent: 4,
  extraPercent: 1.5,
  extraFixedFee: 1,
  pricingRun: {
    ...shopeeResult.pricingRun,
    marketplace: "mercado_livre",
    policyVersion: null,
    sellerType: null,
    sellerReputation: "verde"
  }
};
const mlScenario = {
  id: "scenario-1",
  pricingProductResultId: "result-1",
  listingTypeId: "gold_special",
  buyerShippingStatus: "free",
  logisticType: "drop_off",
  shippingMode: "me2",
  sellerReputation: "verde"
};

function postRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/pricing/approvals", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

function approvalInput(
  patch: Partial<ApprovalHashInput> = {}
): ApprovalHashInput {
  return {
    marketplace: "shopee",
    projectId: "project-1",
    productReviewId: "parent-1",
    approvedPriceCents: 9490,
    costCents: 5000,
    policyVersion: "shopee-br-2026-03",
    storeId: "store-1",
    calculation: {
      desiredMarginBps: 2000,
      sellerType: "cnpj",
      taxBps: 500
    },
    variations: [
      { sku: "VAR-B", blingProductId: "102" },
      { sku: "VAR-A", blingProductId: "101" }
    ],
    ...patch
  };
}

function shopeeEvaluation(priceCents = 9490) {
  return {
    priceCents,
    fees: {
      percentBps: 1400,
      percentFeeCents: 1329,
      fixedFeeCents: 2000,
      cpfExtraCents: 300,
      totalFeeCents: 3629,
      pixSubsidyBps: 500
    },
    taxCents: 475,
    extraPercentCents: 95,
    extraFixedCents: 200,
    totalDeductionsCents: 4399,
    sellerShippingCostCents: 0,
    netReceivableCents: 5861,
    profitCents: 91,
    marginBps: 96
  };
}

function mlEvaluation() {
  return {
    listingTypeId: "gold_special",
    buyerFreeShipping: true,
    mandatoryFreeShipping: false,
    saleFeeAmount: 12,
    percentageFee: 12,
    fixedFeeAmount: 6,
    shippingCostAmount: 15,
    billableWeightG: 500,
    shippingDiscountRate: 50,
    shippingDiscountType: "optional",
    shippingPromotedAmount: 15,
    quoteSource: "official_api",
    quotedAt: "2026-07-27T12:00:00.000Z",
    missingContext: null,
    quoteMetadata: JSON.stringify({ fee: 12, shipping: 15 }),
    suggestedPrice: 94.9,
    quoteConfidence: "official",
    taxAmount: 3.8,
    extraFeeAmount: 2.42,
    netReceivable: 67.9,
    netProfit: 11.68,
    netMarginPercent: 12.31
  };
}

function currentShopeeCalculation() {
  return {
    desiredMarginBps: 2000,
    taxBps: 500,
    extraPercentBps: 100,
    extraFixedCents: 200,
    sellerType: "cpf_over_450",
    percentBps: 1400,
    percentFeeCents: 1329,
    fixedFeeCents: 2000,
    cpfExtraCents: 300,
    totalFeeCents: 3629,
    pixSubsidyBps: 500,
    sellerShippingCostCents: 0,
    taxCents: 475,
    extraPercentCents: 95,
    calculatedExtraFixedCents: 200,
    totalDeductionsCents: 4399,
    netReceivableCents: 5861,
    profitCents: 91,
    marginBps: 96
  };
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  approvalFindUnique.mockReset();
  approvalUpdate.mockReset();
  approvalUpdateMany.mockReset();
  approvalUpsert.mockReset();
  configFindUnique.mockReset();
  productFindMany.mockReset();
  productUpdate.mockReset();
  transaction.mockReset();
  resultFindUnique.mockReset();
  scenarioFindUnique.mockReset();
  evaluateMlPriceScenario.mockReset();
  evaluateShopeePrice.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  resultFindUnique.mockResolvedValue(shopeeResult);
  scenarioFindUnique.mockResolvedValue(null);
  configFindUnique.mockResolvedValue({
    projectId: "project-1",
    marketplace: "shopee",
    blingStoreId: "store-1",
    sellerType: "cpf_over_450"
  });
  productFindMany.mockResolvedValue([variation]);
  evaluateShopeePrice.mockReturnValue(shopeeEvaluation());
  approvalUpsert.mockResolvedValue({ id: "approval-1", status: "approved" });
  approvalUpdate.mockResolvedValue({ id: "approval-1", status: "revoked" });
  approvalUpdateMany.mockResolvedValue({ count: 1 });
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    marketplacePriceApproval: {
      findUnique: approvalFindUnique,
      update: approvalUpdate,
      updateMany: approvalUpdateMany,
      upsert: approvalUpsert
    },
    pricingProductResult: { findUnique: resultFindUnique },
    pricingListingScenario: { findUnique: scenarioFindUnique },
    projectMarketplaceConfig: { findUnique: configFindUnique },
    productReview: { findMany: productFindMany, update: productUpdate }
  }));
});

describe("buildMarketplaceApprovalHash", () => {
  it("produz o mesmo SHA-256 quando apenas a ordem das variacoes muda", () => {
    const first = buildMarketplaceApprovalHash(approvalInput());
    const second = buildMarketplaceApprovalHash(approvalInput({
      variations: [...approvalInput().variations].reverse()
    }));

    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(second).toBe(first);
  });

  it.each([
    ["custo", { costCents: 5001 }],
    ["preco", { approvedPriceCents: 9491 }],
    ["margem", { calculation: { desiredMarginBps: 2001, sellerType: "cnpj", taxBps: 500 } }],
    ["seller type", { calculation: { desiredMarginBps: 2000, sellerType: "cpf_over_450", taxBps: 500 } }],
    ["frete do vendedor", {
      calculation: {
        desiredMarginBps: 2000,
        sellerType: "cnpj",
        taxBps: 500,
        sellerShippingCostCents: 750
      }
    }],
    ["politica", { policyVersion: "shopee-br-2026-04" }],
    ["loja", { storeId: "store-2" }],
    ["sku da variacao", { variations: [{ sku: "VAR-X", blingProductId: "101" }, { sku: "VAR-B", blingProductId: "102" }] }],
    ["id Bling da variacao", { variations: [{ sku: "VAR-A", blingProductId: "999" }, { sku: "VAR-B", blingProductId: "102" }] }],
    ["parametro ML", {
      marketplace: "mercado_livre",
      calculation: {
        desiredMarginBps: 2000,
        listingTypeId: "gold_pro",
        buyerFreeShipping: true
      }
    }]
  ])("muda quando muda %s", (_label, patch) => {
    expect(buildMarketplaceApprovalHash(approvalInput(patch as never)))
      .not.toBe(buildMarketplaceApprovalHash(approvalInput()));
  });
});

describe("POST /api/pricing/approvals", () => {
  it("nao aprova usando custo antigo depois que o cadastro teve o custo removido", async () => {
    resultFindUnique.mockResolvedValue({ ...shopeeResult,
      productReview: { ...parent, cost: null, rawSpreadsheetData: "{}" } });
    const response = await POST(postRequest({ pricingProductResultId: "result-1", approvedPriceCents: 9490, pricingListingScenarioId: null }));
    expect(response.status).toBe(422);
    expect(approvalUpsert).not.toHaveBeenCalled();
  });

  it("recalcula Shopee com dados do servidor e faz upsert por projeto, pai e canal", async () => {
    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: null,
      marketplace: "mercado_livre",
      sellerType: "cnpj"
    }));

    expect(response.status).toBe(200);
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: "Serializable" }
    );
    expect(evaluateShopeePrice).toHaveBeenCalledWith({
      priceCents: 9490,
      costCents: 5000,
      sellerType: "cpf_over_450",
      taxBps: 500,
      extraPercentBps: 100,
      extraFixedCents: 200,
      sellerShippingCostCents: 0
    });
    expect(approvalUpsert).toHaveBeenCalledWith({
      where: {
        projectId_productReviewId_marketplace: {
          projectId: "project-1",
          productReviewId: "parent-1",
          marketplace: "shopee"
        }
      },
      create: expect.objectContaining({
        projectId: "project-1",
        productReviewId: "parent-1",
        pricingProductResultId: "result-1",
        pricingListingScenarioId: null,
        marketplace: "shopee",
        approvedPriceCents: 9490,
        policyVersion: "shopee-br-2026-03",
        approvedById: "user-1",
        status: "approved",
        inputHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        calculationSnapshot: expect.any(String)
      }),
      update: expect.objectContaining({
        pricingProductResultId: "result-1",
        pricingListingScenarioId: null,
        approvedPriceCents: 9490,
        approvedById: "user-1",
        status: "approved",
        invalidatedAt: null,
        inputHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        calculationSnapshot: expect.any(String),
        approvedAt: expect.any(Date)
      })
    });
    expect(JSON.parse(
      approvalUpsert.mock.calls[0][0].create.calculationSnapshot
    )).toMatchObject({
      marketplace: "shopee",
      projectId: "project-1",
      productReviewId: "parent-1",
      approvedPriceCents: 9490,
      costCents: 5000,
      policyVersion: "shopee-br-2026-03",
      storeId: "store-1",
      calculation: expect.objectContaining({
        sellerType: "cpf_over_450",
        desiredMarginBps: 2000
      }),
      variations: [
        { sku: "VAR-1", blingProductId: "101" }
      ]
    });
  });

  it("usa seller type e frete persistidos na rodada ao aprovar", async () => {
    resultFindUnique.mockResolvedValue({
      ...shopeeResult,
      shippingCostAmount: 7.5,
      pricingRun: {
        ...shopeeResult.pricingRun,
        sellerType: "cnpj"
      }
    });
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "shopee",
      blingStoreId: "store-1",
      sellerType: "cnpj"
    });
    evaluateShopeePrice.mockReturnValue({
      priceCents: 12000,
      fees: {
        percentBps: 1400,
        percentFeeCents: 1680,
        fixedFeeCents: 2000,
        cpfExtraCents: 0,
        totalFeeCents: 3680,
        pixSubsidyBps: 500
      },
      taxCents: 600,
      extraPercentCents: 120,
      extraFixedCents: 200,
      sellerShippingCostCents: 750,
      totalDeductionsCents: 5350,
      netReceivableCents: 6650,
      profitCents: 1650,
      marginBps: 1375
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 12000,
      pricingListingScenarioId: null
    }));

    expect(response.status).toBe(200);
    expect(evaluateShopeePrice).toHaveBeenCalledWith({
      priceCents: 12000,
      costCents: 5000,
      sellerType: "cnpj",
      taxBps: 500,
      extraPercentBps: 100,
      extraFixedCents: 200,
      sellerShippingCostCents: 750
    });
    const persisted = approvalUpsert.mock.calls[0][0].create;
    expect(persisted.approvedPriceCents).toBe(12000);
    expect(JSON.parse(persisted.calculationSnapshot)).toMatchObject({
      approvedPriceCents: 12000,
      calculation: {
        sellerType: "cnpj",
        sellerShippingCostCents: 750,
        totalDeductionsCents: 5350,
        netReceivableCents: 6650,
        profitCents: 1650,
        marginBps: 1375
      }
    });
    expect(persisted.inputHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejeita aprovacao quando o seller type atual difere da rodada", async () => {
    resultFindUnique.mockResolvedValue({
      ...shopeeResult,
      pricingRun: {
        ...shopeeResult.pricingRun,
        sellerType: "cnpj"
      }
    });
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "shopee",
      blingStoreId: "store-1",
      sellerType: "cpf_over_450"
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: null
    }));

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: expect.stringContaining("Gere uma nova rodada")
    });
    expect(evaluateShopeePrice).not.toHaveBeenCalled();
    expect(approvalUpsert).not.toHaveBeenCalled();
  });

  it("mapeia conflito serializavel da aprovacao para 409 sem expor 500", async () => {
    transaction.mockRejectedValue({
      code: "P2034",
      message: "Transaction failed due to a write conflict"
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: null
    }));

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: expect.stringContaining("dados mudaram")
    });
    expect(approvalUpsert).not.toHaveBeenCalled();
  });

  it("nao confirma aprovacao quando a corrida e detectada no commit", async () => {
    transaction.mockImplementationOnce(async (
      callback: (database: Record<string, unknown>) => Promise<unknown>
    ) => {
      await callback({
        marketplacePriceApproval: { upsert: approvalUpsert },
        pricingProductResult: { findUnique: resultFindUnique },
        pricingListingScenario: { findUnique: scenarioFindUnique },
        projectMarketplaceConfig: { findUnique: configFindUnique },
        productReview: { findMany: productFindMany, update: productUpdate }
      });
      throw {
        code: "P2034",
        message: "Serializable transaction failed at commit"
      };
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: null
    }));

    expect(approvalUpsert).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: expect.stringContaining("dados mudaram")
    });
  });

  it("usa a politica Shopee corrente mesmo quando a rodada tem versao antiga", async () => {
    resultFindUnique.mockResolvedValue({
      ...shopeeResult,
      pricingRun: {
        ...shopeeResult.pricingRun,
        policyVersion: "shopee-br-2025-legacy"
      }
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: null
    }));

    expect(response.status).toBe(200);
    expect(approvalUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        policyVersion: "shopee-br-2026-03"
      })
    }));
  });

  it.each([0, -1, 94.9, Number.NaN, 100_000_001])(
    "rejeita approvedPriceCents invalido: %s",
    async (approvedPriceCents) => {
      const response = await POST(postRequest({
        pricingProductResultId: "result-1",
        approvedPriceCents,
        pricingListingScenarioId: null
      }));

      expect(response.status).toBe(400);
      expect(approvalUpsert).not.toHaveBeenCalled();
    }
  );

  it("rejeita resultado sem acesso sem revelar sua existencia", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: null
    }));

    expect(response.status).toBe(404);
    expect(evaluateShopeePrice).not.toHaveBeenCalled();
    expect(approvalUpsert).not.toHaveBeenCalled();
  });

  it("rejeita produto-variacao como raiz da aprovacao", async () => {
    resultFindUnique.mockResolvedValue({
      ...shopeeResult,
      productReview: {
        ...parent,
        relationType: "variation",
        parentSku: "PAI-1"
      }
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: null
    }));

    expect(response.status).toBe(422);
    expect(approvalUpsert).not.toHaveBeenCalled();
  });

  it("grava o valor aprovado no cadastro usado para exportação", async () => {
    resultFindUnique.mockResolvedValue(mlResult);
    scenarioFindUnique.mockResolvedValue(mlScenario);
    evaluateMlPriceScenario.mockResolvedValue({ ...mlEvaluation(), suggestedPrice: 123.45 });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      pricingListingScenarioId: "scenario-1",
      approvedPriceCents: 12_345
    }));

    expect(response.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledTimes(1);
    expect(productUpdate).toHaveBeenCalledWith({
      where: { id: "parent-1" },
      data: { price: 123.45 }
    });
  });

  it("exige cenario ML pertencente ao resultado e recalcula o preco aprovado", async () => {
    resultFindUnique.mockResolvedValue({
      ...mlResult,
      pricingRun: {
        ...mlResult.pricingRun,
        policyVersion: "   "
      }
    });
    scenarioFindUnique.mockResolvedValue(mlScenario);
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue(mlEvaluation());

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenario).toHaveBeenCalledWith(expect.objectContaining({
      categoryId: "MLB123",
      listingTypeId: "gold_special",
      price: 94.9,
      cost: 50,
      taxPercent: 4,
      extraPercent: 1.5,
      extraFixedFee: 1,
      buyerFreeShipping: true,
      sellerReputation: "verde"
    }));
    expect(approvalUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        marketplace: "mercado_livre",
        pricingListingScenarioId: "scenario-1",
        policyVersion: "mercado-livre-br-official-2026-07"
      })
    }));
    expect(JSON.parse(
      approvalUpsert.mock.calls[0][0].create.calculationSnapshot
    )).toMatchObject({
      calculation: {
        categoryId: "MLB123",
        categoryStatus: "confirmed_listing",
        categoryRevision: 2,
        categoryConfirmedAt: "2026-07-27T10:00:00.000Z"
      }
    });
    expect(MERCADO_LIVRE_APPROVAL_POLICY_VERSION)
      .toBe("mercado-livre-br-official-2026-07");
  });

  it.each(["suggested", "missing"])(
    "bloqueia categoria ML %s antes da cotacao externa",
    async (categoryStatus) => {
      resultFindUnique.mockResolvedValue({
        ...mlResult,
        categoryStatus,
        categoryConfirmedAt: null
      });
      scenarioFindUnique.mockResolvedValue(mlScenario);

      const response = await POST(postRequest({
        pricingProductResultId: "result-1",
        approvedPriceCents: 9490,
        pricingListingScenarioId: "scenario-1"
      }));

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        ok: false,
        error: "Confirme a categoria do Mercado Livre antes de aprovar."
      });
      expect(evaluateMlPriceScenario).not.toHaveBeenCalled();
      expect(approvalUpsert).not.toHaveBeenCalled();
    }
  );

  it.each([
    "confirmed_listing",
    "confirmed_catalog",
    "confirmed_manual"
  ])("permite aprovar categoria ML %s", async (categoryStatus) => {
    resultFindUnique.mockResolvedValue({
      ...mlResult,
      categoryStatus
    });
    scenarioFindUnique.mockResolvedValue(mlScenario);
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue(mlEvaluation());

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenario).toHaveBeenCalled();
    expect(approvalUpsert).toHaveBeenCalled();
  });

  it("rejeita cotacao ML oficial que nao corresponde ao preco solicitado", async () => {
    resultFindUnique.mockResolvedValue(mlResult);
    scenarioFindUnique.mockResolvedValue(mlScenario);
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue({
      ...mlEvaluation(),
      suggestedPrice: 95
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(422);
    expect(approvalUpsert).not.toHaveBeenCalled();
  });

  it("faz a cotacao ML fora da transacao e recheck DB-only antes do upsert", async () => {
    resultFindUnique.mockResolvedValue(mlResult);
    scenarioFindUnique.mockResolvedValue(mlScenario);
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    let transactionOpen = false;
    let transactionOpenDuringEvaluation: boolean | null = null;
    transaction.mockImplementation(async (
      callback: (database: Record<string, unknown>) => Promise<unknown>
    ) => {
      transactionOpen = true;
      try {
        return await callback({
          marketplacePriceApproval: { upsert: approvalUpsert },
          pricingProductResult: { findUnique: resultFindUnique },
          pricingListingScenario: { findUnique: scenarioFindUnique },
          projectMarketplaceConfig: { findUnique: configFindUnique },
          productReview: { findMany: productFindMany, update: productUpdate }
        });
      } finally {
        transactionOpen = false;
      }
    });
    evaluateMlPriceScenario.mockImplementation(async () => {
      transactionOpenDuringEvaluation = transactionOpen;
      return mlEvaluation();
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(200);
    expect(transactionOpenDuringEvaluation).toBe(false);
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: "Serializable" }
    );
    expect(approvalUpsert).toHaveBeenCalledTimes(1);
  });

  it("aborta ML se o custo muda entre a cotacao oficial e o upsert", async () => {
    const oldResult = { ...mlResult };
    const changedResult = {
      ...mlResult,
      productReview: { ...parent, cost: 51 }
    };
    resultFindUnique
      .mockResolvedValueOnce(oldResult)
      .mockResolvedValueOnce(oldResult)
      .mockResolvedValueOnce(changedResult);
    scenarioFindUnique.mockResolvedValue(mlScenario);
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue(mlEvaluation());

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(409);
    expect(evaluateMlPriceScenario).toHaveBeenCalledOnce();
    expect(approvalUpsert).not.toHaveBeenCalled();
  });

  it("usa a politica ML corrente na aprovacao e revalidacao entre rodadas legadas", async () => {
    resultFindUnique.mockResolvedValue({
      ...mlResult,
      pricingRun: {
        ...mlResult.pricingRun,
        policyVersion: "mercado-livre-legacy-a"
      }
    });
    scenarioFindUnique.mockResolvedValue(mlScenario);
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue(mlEvaluation());

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));
    expect(response.status).toBe(200);
    const created = approvalUpsert.mock.calls[0][0].create;
    expect(created.policyVersion)
      .toBe(MERCADO_LIVRE_APPROVAL_POLICY_VERSION);

    approvalFindUnique.mockResolvedValue({
      id: "approval-ml",
      status: "approved",
      inputHash: created.inputHash,
      approvedPriceCents: 9490,
      pricingProductResultId: "result-1",
      pricingListingScenarioId: "scenario-1"
    });
    resultFindUnique.mockResolvedValue({
      ...mlResult,
      pricingRun: {
        ...mlResult.pricingRun,
        policyVersion: "mercado-livre-legacy-b"
      }
    });

    await expect(loadApprovalState("approval-ml")).resolves.toMatchObject({
      status: "approved"
    });
    expect(approvalUpdate).not.toHaveBeenCalled();
  });

  it("recalcula ML com as dimensoes persistidas no metadata do cenario", async () => {
    resultFindUnique.mockResolvedValue({
      ...mlResult,
      productReview: {
        ...parent,
        rawSpreadsheetData: JSON.stringify({ Custo: 50 })
      }
    });
    scenarioFindUnique.mockResolvedValue({
      ...mlScenario,
      quoteMetadata: JSON.stringify({
        request: {
          dimensions: {
            heightCm: 11,
            widthCm: 13,
            lengthCm: 21,
            weightG: 750
          }
        }
      })
    });
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue(mlEvaluation());

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenario).toHaveBeenCalledWith(
      expect.objectContaining({
        dimensions: {
          heightCm: 11,
          widthCm: 13,
          lengthCm: 21,
          weightG: 750
        }
      })
    );
  });

  it("faz fallback para a planilha quando quoteMetadata e JSON null", async () => {
    resultFindUnique.mockResolvedValue(mlResult);
    scenarioFindUnique.mockResolvedValue({
      ...mlScenario,
      quoteMetadata: "null"
    });
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue(mlEvaluation());

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenario).toHaveBeenCalledWith(
      expect.objectContaining({
        dimensions: {
          heightCm: 10,
          widthCm: 12,
          lengthCm: 20,
          weightG: 500
        }
      })
    );
  });

  it("faz fallback para a planilha quando weightG do metadata arredonda para zero", async () => {
    resultFindUnique.mockResolvedValue(mlResult);
    scenarioFindUnique.mockResolvedValue({
      ...mlScenario,
      quoteMetadata: JSON.stringify({
        request: {
          dimensions: {
            heightCm: 11,
            widthCm: 13,
            lengthCm: 21,
            weightG: 0.4
          }
        }
      })
    });
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue(mlEvaluation());

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(200);
    expect(evaluateMlPriceScenario).toHaveBeenCalledWith(
      expect.objectContaining({
        dimensions: {
          heightCm: 10,
          widthCm: 12,
          lengthCm: 20,
          weightG: 500
        }
      })
    );
  });

  it("rejeita cenario de outro resultado", async () => {
    resultFindUnique.mockResolvedValue(mlResult);
    scenarioFindUnique.mockResolvedValue({
      ...mlScenario,
      pricingProductResultId: "result-2"
    });

    const response = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));

    expect(response.status).toBe(400);
    expect(approvalUpsert).not.toHaveBeenCalled();
  });

  it("exige cenario para ML e exige nulo para Shopee", async () => {
    resultFindUnique.mockResolvedValue(mlResult);
    const mlResponse = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: null
    }));
    expect(mlResponse.status).toBe(400);

    resultFindUnique.mockResolvedValue(shopeeResult);
    const shopeeResponse = await POST(postRequest({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    }));
    expect(shopeeResponse.status).toBe(400);
    expect(approvalUpsert).not.toHaveBeenCalled();
  });
});

describe("loadApprovalState", () => {
  const approvalUpdatedAt = new Date("2026-07-28T12:00:00.000Z");

  it("muda sourceHash e torna aprovacao ML stale ao incrementar categoryRevision", async () => {
    scenarioFindUnique.mockResolvedValue(mlScenario);
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue(mlEvaluation());
    resultFindUnique.mockResolvedValue({
      ...mlResult,
      categoryRevision: 2
    });

    const previous = await deriveMarketplaceApprovalSnapshot({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    });

    resultFindUnique.mockResolvedValue({
      ...mlResult,
      categoryRevision: 3
    });
    const current = await deriveMarketplaceApprovalSnapshot({
      pricingProductResultId: "result-1",
      approvedPriceCents: 9490,
      pricingListingScenarioId: "scenario-1"
    });
    expect(current.sourceHash).not.toBe(previous.sourceHash);

    approvalFindUnique.mockResolvedValue({
      id: "approval-ml",
      status: "approved",
      inputHash: previous.inputHash,
      approvedPriceCents: 9490,
      pricingProductResultId: "result-1",
      pricingListingScenarioId: "scenario-1",
      updatedAt: approvalUpdatedAt
    });

    await expect(loadApprovalState("approval-ml")).resolves.toEqual({
      status: "stale",
      reason: "Os dados usados na aprovação mudaram."
    });
    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "approval-ml",
        status: "approved",
        inputHash: previous.inputHash,
        updatedAt: approvalUpdatedAt
      },
      data: {
        status: "stale",
        invalidatedAt: expect.any(Date)
      }
    });
  });

  it("mantem approved quando o hash recalculado ainda coincide", async () => {
    const inputHash = buildMarketplaceApprovalHash(approvalInput({
      calculation: currentShopeeCalculation(),
      variations: [
        { sku: "VAR-1", blingProductId: "101" }
      ]
    }));
    approvalFindUnique.mockResolvedValue({
      id: "approval-1",
      status: "approved",
      inputHash,
      approvedPriceCents: 9490,
      pricingProductResultId: "result-1",
      pricingListingScenarioId: null,
      updatedAt: approvalUpdatedAt
    });

    const state = await loadApprovalState("approval-1");

    expect(state).toMatchObject({
      status: "approved",
      approval: { id: "approval-1", inputHash }
    });
    expect(approvalUpdateMany).not.toHaveBeenCalled();
  });

  it("persiste stale e invalidatedAt quando o custo atual muda", async () => {
    const inputHash = buildMarketplaceApprovalHash(approvalInput({
      calculation: currentShopeeCalculation(),
      variations: [
        { sku: "VAR-1", blingProductId: "101" }
      ]
    }));
    approvalFindUnique.mockResolvedValue({
      id: "approval-1",
      status: "approved",
      inputHash,
      approvedPriceCents: 9490,
      pricingProductResultId: "result-1",
      pricingListingScenarioId: null,
      updatedAt: approvalUpdatedAt
    });
    resultFindUnique.mockResolvedValue({
      ...shopeeResult,
      productReview: {
        ...parent,
        cost: 51
      }
    });

    const state = await loadApprovalState("approval-1");

    expect(state).toEqual({
      status: "stale",
      reason: "Os dados usados na aprovação mudaram."
    });
    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "approval-1",
        status: "approved",
        inputHash,
        updatedAt: approvalUpdatedAt
      },
      data: {
        status: "stale",
        invalidatedAt: expect.any(Date)
      }
    });
  });

  it("persiste stale em vez de lancar quando seller type atual difere da rodada", async () => {
    const inputHash = buildMarketplaceApprovalHash(approvalInput({
      calculation: currentShopeeCalculation(),
      variations: [
        { sku: "VAR-1", blingProductId: "101" }
      ]
    }));
    approvalFindUnique.mockResolvedValue({
      id: "approval-1",
      status: "approved",
      inputHash,
      approvedPriceCents: 9490,
      pricingProductResultId: "result-1",
      pricingListingScenarioId: null,
      updatedAt: approvalUpdatedAt
    });
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "shopee",
      blingStoreId: "store-1",
      sellerType: "cnpj"
    });

    const state = await loadApprovalState("approval-1");

    expect(state).toEqual({
      status: "stale",
      reason: "Os dados usados na aprovação mudaram."
    });
    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "approval-1",
        status: "approved",
        inputHash,
        updatedAt: approvalUpdatedAt
      },
      data: {
        status: "stale",
        invalidatedAt: expect.any(Date)
      }
    });
  });

  it("não marca stale uma reaprovação concorrente que venceu o CAS", async () => {
    const oldHash = buildMarketplaceApprovalHash(approvalInput({
      calculation: currentShopeeCalculation(),
      variations: [{ sku: "VAR-1", blingProductId: "101" }]
    }));
    const newApproval = {
      id: "approval-1",
      status: "approved",
      inputHash: "hash-da-reaprovacao",
      approvedPriceCents: 10_500,
      pricingProductResultId: "result-new",
      pricingListingScenarioId: null,
      updatedAt: new Date("2026-07-28T12:01:00.000Z")
    };
    approvalFindUnique
      .mockResolvedValueOnce({
        id: "approval-1",
        status: "approved",
        inputHash: oldHash,
        approvedPriceCents: 9490,
        pricingProductResultId: "result-1",
        pricingListingScenarioId: null,
        updatedAt: approvalUpdatedAt
      })
      .mockResolvedValueOnce(newApproval);
    resultFindUnique.mockResolvedValue({
      ...shopeeResult,
      productReview: { ...parent, cost: 51 }
    });
    approvalUpdateMany.mockResolvedValueOnce({ count: 0 });

    await expect(loadApprovalState("approval-1")).resolves.toEqual({
      status: "approved",
      approval: newApproval
    });
  });

  it("bloqueia em cotacao ML indisponivel sem invalidar a aprovacao", async () => {
    approvalFindUnique.mockResolvedValue({
      id: "approval-ml",
      status: "approved",
      inputHash: "hash-anterior",
      approvedPriceCents: 9490,
      pricingProductResultId: "result-1",
      pricingListingScenarioId: "scenario-1"
    });
    resultFindUnique.mockResolvedValue(mlResult);
    scenarioFindUnique.mockResolvedValue(mlScenario);
    configFindUnique.mockResolvedValue({
      projectId: "project-1",
      marketplace: "mercado_livre",
      blingStoreId: "store-ml",
      sellerType: null
    });
    evaluateMlPriceScenario.mockResolvedValue({
      ...mlEvaluation(),
      suggestedPrice: null,
      quoteConfidence: "unavailable",
      missingContext: "/sites/MLB/listing_prices: HTTP 503"
    });

    await expect(loadApprovalState("approval-ml")).rejects.toThrow(
      "HTTP 503"
    );
    expect(approvalUpdate).not.toHaveBeenCalled();
  });

  it("retorna missing para aprovacao ausente ou revogada", async () => {
    approvalFindUnique.mockResolvedValue(null);
    await expect(loadApprovalState("missing")).resolves.toEqual({
      status: "missing"
    });

    approvalFindUnique.mockResolvedValue({
      id: "approval-1",
      status: "revoked"
    });
    await expect(loadApprovalState("approval-1")).resolves.toEqual({
      status: "missing"
    });
  });
});

describe("DELETE /api/pricing/approvals/[id]", () => {
  it("muda uma aprovacao acessivel para revoked", async () => {
    approvalFindUnique.mockResolvedValue({
      id: "approval-1",
      project
    });

    const response = await DELETE(
      new Request("http://localhost/api/pricing/approvals/approval-1", {
        method: "DELETE"
      }),
      { params: Promise.resolve({ id: "approval-1" }) }
    );

    expect(response.status).toBe(200);
    expect(approvalUpdate).toHaveBeenCalledWith({
      where: { id: "approval-1" },
      data: {
        status: "revoked",
        invalidatedAt: expect.any(Date)
      }
    });
  });
});

describe("aprovacao TikTok Shop", () => {
  const tiktokResult = {
    id: "result-tiktok-1",
    productReviewId: "parent-1",
    categoryId: null,
    categoryStatus: null,
    categoryRevision: 0,
    categoryConfirmedAt: null,
    cost: 50,
    taxPercent: 5,
    extraPercent: 0,
    extraFixedFee: 0,
    shippingCostAmount: null,
    desiredMarginPercent: 20,
    productReview: parent,
    pricingRun: {
      projectId: "project-1",
      marketplace: "tiktok",
      policyVersion: "tiktok-br-2026-07",
      sellerType: null,
      sellerReputation: null,
      project
    }
  };

  beforeEach(() => {
    resultFindUnique.mockResolvedValue(tiktokResult);
    configFindUnique.mockResolvedValue(null);
    productFindMany.mockResolvedValue([]);
    evaluateTikTokPrice.mockReturnValue({
      priceCents: 8_000,
      costCents: 5_000,
      fees: { percentBps: 600, percentFeeCents: 480, fixedFeeCents: 600, totalFeeCents: 1_080 },
      shippingServiceFeeCents: 480,
      taxCents: 400,
      extraPercentCents: 0,
      extraFixedCents: 0,
      totalDeductionsCents: 1_960,
      netReceivableCents: 6_040,
      profitCents: 1_040,
      marginBps: 1_300,
      policyVersion: "tiktok-br-2026-07"
    });
    approvalUpsert.mockResolvedValue({
      id: "approval-tiktok-1",
      status: "approved",
      approvedPriceCents: 8_000
    });
    transaction.mockImplementation(async (callback: any) => callback({
      pricingProductResult: { findUnique: resultFindUnique },
      pricingListingScenario: { findUnique: scenarioFindUnique },
      projectMarketplaceConfig: { findUnique: configFindUnique },
      productReview: { findMany: productFindMany, update: productUpdate },
      marketplacePriceApproval: { upsert: approvalUpsert }
    }));
  });

  it("aprova preco TikTok usando evaluateTikTokPrice, sem exigir cenario de anuncio", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);

    const response = await POST(new Request("http://localhost/api/pricing/approvals", {
      method: "POST",
      body: JSON.stringify({
        pricingProductResultId: "result-tiktok-1",
        approvedPriceCents: 8_000,
        pricingListingScenarioId: null
      })
    }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(evaluateTikTokPrice).toHaveBeenCalledWith({
      priceCents: 8_000,
      costCents: 5_000,
      taxBps: 500,
      extraPercentBps: 0,
      extraFixedCents: 0
    });
    expect(scenarioFindUnique).not.toHaveBeenCalled();
    expect(approvalUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ marketplace: "tiktok" })
      })
    );
  });

  it("rejeita pricingListingScenarioId informado pro TikTok (igual a Shopee)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);

    const response = await POST(new Request("http://localhost/api/pricing/approvals", {
      method: "POST",
      body: JSON.stringify({
        pricingProductResultId: "result-tiktok-1",
        approvedPriceCents: 8_000,
        pricingListingScenarioId: "algum-cenario"
      })
    }));

    expect(response.status).toBe(400);
    const payload = await response.json();
    expect(payload.error).toMatch(/não aceita cenário/i);
  });
});
