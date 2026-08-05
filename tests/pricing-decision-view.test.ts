import { describe, expect, it } from "vitest";
import { toPricingDecision } from "@/lib/pricing-decision-view";

describe("toPricingDecision", () => {
  it("calcula lucro liquido sem contar a taxa fixa duas vezes", () => {
    const decision = toPricingDecision({
      status: "ok",
      error: null,
      cost: 20,
      suggestedPrice: 50,
      marketplaceFeeAmount: 12,
      shippingCostAmount: 5,
      competitorAverage: 48,
      competitorCount: 3,
      desiredMarginPercent: 26,
      competitivenessStatus: "acima do mercado"
    });

    expect(decision.profit).toBe(13);
    expect(decision.status).toBe("Acima do mercado");
    expect(decision.statusTone).toBe("warn");
  });

  it("nao inventa lucro quando o custo esta ausente, mas preco/taxas continuam calculados", () => {
    const decision = toPricingDecision({
      status: "ok",
      error: null,
      cost: null,
      suggestedPrice: 50,
      marketplaceFeeAmount: 12,
      shippingCostAmount: 5,
      taxPercent: 6,
      extraPercent: 2,
      extraFixedFee: 1,
      competitorAverage: null,
      competitorCount: 0,
      desiredMarginPercent: null,
      competitivenessStatus: "sem concorrente"
    });

    expect(decision.profit).toBeNull();
    expect(decision.status).toBe("Sem custo");
    // Preco/taxas/"voce recebe" NAO dependem de custo - so lucro/margem ficam
    // indisponiveis. Trava esse comportamento contra regressao futura.
    expect(decision.netReceivable).toBe(33);
    expect(decision.taxAmount).toBe(3);
    expect(decision.extraFeeAmount).toBe(2);
  });

  it("prioriza prejuizo na mediana quando a rodada identificou essa condicao", () => {
    const decision = toPricingDecision({
      status: "ok",
      error: null,
      cost: 50,
      suggestedPrice: 80,
      marketplaceFeeAmount: 16,
      shippingCostAmount: 5,
      competitorAverage: 60,
      competitorCount: 2,
      desiredMarginPercent: 11,
      competitivenessStatus: "prejuizo na mediana"
    });

    expect(decision.status).toBe("Prejuizo na mediana");
    expect(decision.statusTone).toBe("danger");
  });

  it("desconta imposto e taxas extras do lucro exibido", () => {
    const decision = toPricingDecision({
      status: "ok",
      error: null,
      cost: 50,
      suggestedPrice: 100,
      marketplaceFeeAmount: 15,
      shippingCostAmount: 10,
      taxPercent: 6,
      extraPercent: 2,
      extraFixedFee: 3,
      competitorAverage: null,
      competitorCount: 0,
      desiredMarginPercent: 16,
      competitivenessStatus: "sem concorrente"
    });

    expect(decision.netReceivable).toBe(75);
    expect(decision.taxAmount).toBe(6);
    expect(decision.extraFeeAmount).toBe(5);
    expect(decision.profit).toBe(14);
  });
});
