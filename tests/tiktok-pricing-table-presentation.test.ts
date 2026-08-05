import { describe, expect, it } from "vitest";
import { persistedPresentation, presentationFor } from "@/components/TikTokPricingTable";

const baseResult = {
  id: "result-1",
  productReviewId: "review-1",
  productName: "Produto Teste",
  sku: "SKU-1",
  cost: null,
  suggestedPrice: 100,
  marketplaceFeeAmount: 10,
  fixedFeeAmount: 2,
  shippingCostAmount: 5,
  taxPercent: 0,
  extraPercent: 0,
  extraFixedFee: 0,
  rawMarketplaceFee: null,
  productReview: null
};

describe("persistedPresentation (TikTok)", () => {
  it("custo ausente: preco/taxas/voce-recebe calculados, lucro/margem null (nao descarta a linha)", () => {
    const presentation = persistedPresentation(baseResult);

    expect(presentation).not.toBeNull();
    expect(presentation?.priceCents).toBe(10_000);
    expect(presentation?.totalFeeCents).toBe(1_700);
    expect(presentation?.netReceivableCents).toBe(8_300);
    expect(presentation?.profitCents).toBeNull();
    expect(presentation?.marginBps).toBeNull();
  });

  it("custo presente: lucro/margem calculados normalmente (regressao)", () => {
    const presentation = persistedPresentation({ ...baseResult, cost: 40 });

    expect(presentation?.profitCents).toBe(4_300);
    expect(presentation?.marginBps).toBe(4_300);
  });

  it("preco ausente/invalido continua descartando a linha inteira", () => {
    expect(persistedPresentation({ ...baseResult, suggestedPrice: null })).toBeNull();
    expect(persistedPresentation({ ...baseResult, suggestedPrice: 0 })).toBeNull();
  });
});

describe("presentationFor - edicao ao vivo de preco (TikTok)", () => {
  it("editando preco sem custo: preco/taxas calculados, lucro/margem null", () => {
    const presentation = presentationFor(baseResult, "100,00", undefined);

    expect(presentation).not.toBeNull();
    expect(presentation?.priceCents).toBe(10_000);
    expect(presentation?.profitCents).toBeNull();
    expect(presentation?.marginBps).toBeNull();
  });

  it("editando preco com custo editado na propria linha: lucro/margem calculados", () => {
    const presentation = presentationFor(baseResult, "100,00", "40,00");

    // Edicao ao vivo recalcula fees pelo motor evaluateTikTokPrice (faixa de
    // preco >= R$50: 6% + R$6 comissao + 6% frete), diferente dos campos de
    // fee persistidos em baseResult - por isso o resultado difere do teste
    // de persistedPresentation acima.
    expect(presentation?.profitCents).toBe(4_200);
  });
});
