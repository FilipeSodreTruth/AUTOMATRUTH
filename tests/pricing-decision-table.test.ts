import { describe, expect, it } from "vitest";
import { buyerFreeShipping, commissionAmount, filterPricingDecisions, listingTypePresentation, type PricingDecisionResult } from "@/components/PricingDecisionTable";

const readyResult = {
  id: "ready",
  productName: "Caixa de som Xiaomi",
  sku: "XIA-01",
  status: "ok",
  error: null,
  cost: 80,
  suggestedPrice: 150,
  marketplaceFeeAmount: 25,
  shippingCostAmount: 10,
  competitorAverage: 155,
  competitorCount: 3,
  desiredMarginPercent: 23,
  competitivenessStatus: "competitivo",
  categoryName: null,
  categoryId: "MLB123",
  currentPrice: null,
  competitorMin: null,
  competitorMax: null,
  marketplaceFeePercent: 12,
  fixedFeeAmount: 0,
  buyerFreeShipping: false,
  listingTypeId: "gold_special",
  competitors: []
} satisfies PricingDecisionResult;

const noCompetitorResult = {
  ...readyResult,
  id: "missing-market",
  productName: "Bandeja de silicone",
  sku: "BAN-02",
  competitorAverage: null,
  competitorCount: 0,
  competitivenessStatus: "sem concorrente"
};

describe("filterPricingDecisions", () => {
  it("filtra produtos sem concorrentes mantendo seus dados de decisao", () => {
    const rows = filterPricingDecisions([readyResult, noCompetitorResult], "missing-competitors", "");

    expect(rows).toHaveLength(1);
    expect(rows[0].result.productName).toBe("Bandeja de silicone");
    expect(rows[0].decision.profit).toBe(35);
  });

  it("busca por SKU dentro do filtro atual", () => {
    const rows = filterPricingDecisions([readyResult, noCompetitorResult], "all", "ban-02");

    expect(rows.map((row) => row.result.id)).toEqual(["missing-market"]);
  });

  it("marca como erro uma recomendacao antiga cujo cenario salvo ficou abaixo da margem alvo", () => {
    const rows = filterPricingDecisions([{
      ...readyResult,
      id: "stale-negative-margin",
      listingTypeId: "gold_special",
      desiredMarginPercent: 10,
      scenarios: [{
        listingTypeId: "gold_special",
        suggestedPrice: 150,
        marketplaceFeePercent: 12,
        marketplaceFeeAmount: 18,
        fixedFeeAmount: 0,
        shippingCostAmount: 10,
        taxAmount: 0,
        extraFeeAmount: 0,
        netReceivable: 122,
        netProfit: -1,
        netMarginPercent: -0.67,
        buyerShippingStatus: "paid_by_buyer",
        quoteConfidence: "table",
        missingContext: null
      }]
    }], "all", "");

    expect(rows[0].decision.status).toBe("Erro");
  });
});

describe("listingTypePresentation", () => {
  it("nomeia os tipos de anuncio do Mercado Livre sem expor ids tecnicos", () => {
    expect(listingTypePresentation("gold_special")).toMatchObject({ label: "Clássico", tone: "muted" });
    expect(listingTypePresentation("gold_pro")).toMatchObject({ label: "Premium", tone: "ok" });
  });

  it("nao presume o tipo quando a rodada nao informou esse dado", () => {
    expect(listingTypePresentation(null)).toMatchObject({ label: "Tipo não confirmado", tone: "warn" });
  });
});

describe("commissionAmount", () => {
  it("separa a comissao percentual da taxa fixa sem repetir a cobranca", () => {
    expect(commissionAmount(17, 5)).toBe(12);
  });
});

describe("buyerFreeShipping", () => {
  it("mantem frete gratis em resultados antigos quando o preco ja atingiu o limite obrigatorio", () => {
    expect(buyerFreeShipping(false, 79.9)).toBe(true);
    expect(buyerFreeShipping(false, 79.89)).toBe(false);
  });
});
