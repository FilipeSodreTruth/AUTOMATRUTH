import { describe, expect, it } from "vitest";
import { persistedPresentation, presentationFor } from "@/components/ShopeePricingTable";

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

describe("persistedPresentation (Shopee)", () => {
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
    // marginBps = round(profitCents * 10_000 / priceCents) = round(4_300 * 10_000 / 10_000) = 4_300
    // (o brief original tinha 430 aqui, um erro de digitacao/calculo - corrigido apos
    // rederivar a formula em persistedPresentation e rodar o teste)
    expect(presentation?.marginBps).toBe(4_300);
  });

  it("preco ausente/invalido continua descartando a linha inteira", () => {
    expect(persistedPresentation({ ...baseResult, suggestedPrice: null })).toBeNull();
    expect(persistedPresentation({ ...baseResult, suggestedPrice: 0 })).toBeNull();
  });
});

describe("presentationFor - edicao ao vivo de preco (Shopee)", () => {
  it("editando preco sem custo: preco/taxas calculados, lucro/margem null", () => {
    const presentation = presentationFor(baseResult, "100,00", undefined, "cnpj");

    expect(presentation).not.toBeNull();
    expect(presentation?.priceCents).toBe(10_000);
    expect(presentation?.profitCents).toBeNull();
    expect(presentation?.marginBps).toBeNull();
  });

  it("editando preco com custo editado na propria linha: lucro/margem calculados", () => {
    const presentation = presentationFor(baseResult, "100,00", "40,00", "cnpj");

    // Edicao ao vivo recalcula fees pelo motor evaluateShopeePrice (preco >= R$80:
    // 14% + R$20,00 fixo, cnpj sem taxa extra) + frete do vendedor (R$5,00),
    // diferente dos campos de fee persistidos em baseResult (R$10,00 + R$2,00) -
    // por isso o resultado difere do teste de persistedPresentation acima.
    // netReceivableCents = 10_000 - (1_400 + 2_000 + 500) = 6_100
    // profitCents = 6_100 - 4_000 = 2_100
    // (o brief original tinha 4_300 aqui, reutilizando por engano o valor do
    // teste de persistedPresentation - corrigido rodando evaluateShopeePrice
    // diretamente com os mesmos parametros)
    expect(presentation?.profitCents).toBe(2_100);
  });
});
