import { afterEach, describe, expect, it, vi } from "vitest";
import {
  commitSimulationFailure,
  commissionAmount,
  feeLabel,
  filterPricingDecisions,
  findScenario,
  formatCommissionPercent,
  listingTypePresentation,
  officialBuyerFreeShippingChoice,
  scenarioMetadataPresentation,
  scenarioRequiresFreeShipping,
  scheduleSimulationRequest,
  settleSimulationLoading,
  simulationQuoteKey,
  simulationQuotePresentation,
  selectSimulatorScenario,
  startSimulationRequest,
  commitSimulationResponse,
  unavailableScenarioMessage,
  type PricingDecisionResult
} from "@/components/PricingDecisionTable";
import {
  deriveMlMarketPosition
} from "@/components/pricing/MlMarketPosition";

afterEach(() => {
  vi.useRealTimers();
});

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

  it("valida a margem salva pela combinacao exata de anuncio e frete", () => {
    const rows = filterPricingDecisions([{
      ...readyResult,
      buyerFreeShipping: true,
      desiredMarginPercent: 10,
      scenarios: [
        {
          listingTypeId: "gold_special",
          suggestedPrice: 150,
          marketplaceFeePercent: 12,
          marketplaceFeeAmount: 18,
          fixedFeeAmount: 0,
          shippingCostAmount: 10,
          taxAmount: 0,
          extraFeeAmount: 0,
          netReceivable: 122,
          netProfit: -7.5,
          netMarginPercent: -5,
          buyerShippingStatus: "paid_by_buyer",
          quoteConfidence: "official",
          missingContext: null
        },
        {
          listingTypeId: "gold_special",
          suggestedPrice: 150,
          marketplaceFeePercent: 12,
          marketplaceFeeAmount: 18,
          fixedFeeAmount: 0,
          shippingCostAmount: 2,
          taxAmount: 0,
          extraFeeAmount: 0,
          netReceivable: 130,
          netProfit: 30,
          netMarginPercent: 20,
          buyerShippingStatus: "free",
          quoteConfidence: "official",
          missingContext: null
        }
      ]
    }], "all", "");

    expect(rows[0].decision.status).toBe("Pronto");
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

describe("formatCommissionPercent", () => {
  it("preserva a aliquota decimal oficial com separador brasileiro", () => {
    expect(formatCommissionPercent(10.5)).toBe("10,5%");
    expect(formatCommissionPercent(10.55)).toBe("10,55%");
  });

  it("nao acrescenta casas decimais a uma aliquota inteira", () => {
    expect(formatCommissionPercent(12)).toBe("12%");
  });
});

describe("feeLabel", () => {
  it("combina valor, aliquota decimal e tarifa fixa sem arredondar a aliquota", () => {
    expect(feeLabel(24.55, 10.5, 2)).toBe("R$ 24,55 · 10,5% · + R$ 2,00");
  });
});

describe("scenarioRequiresFreeShipping", () => {
  it("usa somente a obrigatoriedade devolvida pela cotacao oficial", () => {
    expect(scenarioRequiresFreeShipping({ mandatoryFreeShipping: true })).toBe(true);
    expect(scenarioRequiresFreeShipping({ mandatoryFreeShipping: false })).toBe(false);
    expect(scenarioRequiresFreeShipping(null)).toBe(false);
  });

  it("nao decide obrigatoriedade pelo preco", () => {
    expect(scenarioRequiresFreeShipping({ suggestedPrice: 999 } as any)).toBe(false);
  });
});

describe("findScenario", () => {
  const scenarios = [
    { listingTypeId: "gold_special", buyerFreeShipping: false, netReceivable: 80 },
    { listingTypeId: "gold_special", buyerFreeShipping: true, netReceivable: 70 },
    { listingTypeId: "gold_pro", buyerFreeShipping: false, netReceivable: 75 },
    { listingTypeId: "gold_pro", buyerFreeShipping: true, netReceivable: 65 }
  ];

  it("seleciona pela combinacao de anuncio e escolha de frete", () => {
    expect(findScenario(scenarios, "gold_special", false)?.netReceivable).toBe(80);
    expect(findScenario(scenarios, "gold_special", true)?.netReceivable).toBe(70);
    expect(findScenario(scenarios, "gold_pro", false)?.netReceivable).toBe(75);
    expect(findScenario(scenarios, "gold_pro", true)?.netReceivable).toBe(65);
  });
});

describe("officialBuyerFreeShippingChoice", () => {
  it("promove a escolha paga somente quando a resposta oficial exige frete gratis", () => {
    expect(officialBuyerFreeShippingChoice(false, [
      { listingTypeId: "gold_special", buyerFreeShipping: false, mandatoryFreeShipping: true }
    ], "gold_special")).toBe(true);
    expect(officialBuyerFreeShippingChoice(false, [
      { listingTypeId: "gold_special", buyerFreeShipping: false, mandatoryFreeShipping: false }
    ], "gold_special")).toBe(false);
  });
});

describe("selectSimulatorScenario", () => {
  it("nao reutiliza o cenario pago ao alternar para gratis antes da resposta", () => {
    const paidScenario = {
      listingTypeId: "gold_special",
      buyerFreeShipping: false,
      netMarginPercent: 15
    };

    expect(selectSimulatorScenario([paidScenario], "gold_special", false)).toBe(paidScenario);
    expect(selectSimulatorScenario([paidScenario], "gold_special", true)).toBeUndefined();
  });
});

describe("startSimulationRequest", () => {
  it("invalida uma resposta antiga quando o preco seguinte fica invalido", () => {
    const generation = { current: 0 };
    const oldRequest = startSimulationRequest(generation, 150);
    const invalidRequest = startSimulationRequest(generation, 0);

    expect(oldRequest).toMatchObject({ requestId: 1, shouldRequest: true });
    expect(invalidRequest).toMatchObject({ requestId: 2, shouldRequest: false });
    expect(oldRequest.requestId).not.toBe(generation.current);
  });

  it("impede resposta e finally antigos de alterar cenarios ou loading apos preco invalido", async () => {
    const generation = { current: 0 };
    const oldRequest = startSimulationRequest(generation, 150);
    let scenarios = ["persistido"];
    let loading = true;
    const oldResponse = Promise.resolve(["resposta-antiga"]);

    startSimulationRequest(generation, Number.NaN);
    loading = false;
    const resolvedScenarios = await oldResponse;
    commitSimulationResponse(
      generation,
      oldRequest.requestId,
      resolvedScenarios,
      (next) => { scenarios = next; }
    );
    settleSimulationLoading(
      generation,
      oldRequest.requestId,
      (next) => { loading = next; }
    );

    expect(scenarios).toEqual(["persistido"]);
    expect(loading).toBe(false);
  });
});

describe("ProductSimulator quote lifecycle", () => {
  it("marca a nova combinacao como atualizando durante o debounce e nao exibe a cotacao anterior", () => {
    vi.useFakeTimers();
    const requestQuote = vi.fn();
    const previousScenarios = [{
      listingTypeId: "gold_special",
      buyerFreeShipping: false,
      suggestedPrice: 150
    }];
    const previousKey = simulationQuoteKey(150, "gold_special", false);
    const next = simulationQuotePresentation({
      requestedKey: simulationQuoteKey(175, "gold_special", false),
      quoteKey: previousKey,
      status: "ready",
      error: null,
      scenarios: previousScenarios
    });

    const cancel = scheduleSimulationRequest(requestQuote);

    expect(next).toMatchObject({
      status: "updating",
      error: null,
      scenarios: []
    });
    expect(requestQuote).not.toHaveBeenCalled();
    vi.advanceTimersByTime(549);
    expect(requestQuote).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(requestQuote).toHaveBeenCalledTimes(1);
    cancel();
  });

  it("mantem a falha da requisicao atual e ignora uma rejeicao antiga que chega depois", async () => {
    const generation = { current: 0 };
    const older = startSimulationRequest(generation, 150);
    const current = startSimulationRequest(generation, 175);
    let quote: {
      key: string;
      status: "ready" | "unavailable";
      error: string | null;
      scenarios: string[];
    } = {
      key: simulationQuoteKey(150, "gold_special", false),
      status: "ready",
      error: null,
      scenarios: ["cotacao-antiga"]
    };

    commitSimulationFailure(
      generation,
      current.requestId,
      simulationQuoteKey(175, "gold_special", false),
      "Falha ao atualizar a cotação oficial.",
      (next) => { quote = next; }
    );
    await Promise.resolve();
    commitSimulationFailure(
      generation,
      older.requestId,
      simulationQuoteKey(150, "gold_special", false),
      "Falha antiga.",
      (next) => { quote = next; }
    );

    expect(quote).toEqual({
      key: simulationQuoteKey(175, "gold_special", false),
      status: "unavailable",
      error: "Falha ao atualizar a cotação oficial.",
      scenarios: []
    });
  });
});

describe("scenarioMetadataPresentation", () => {
  it("preserva metadados oficiais no cenario obrigatorio indisponivel", () => {
    expect(scenarioMetadataPresentation({
      quoteSource: "official_api_cache",
      quoteConfidence: "unavailable",
      mandatoryFreeShipping: true,
      billableWeightG: 1250,
      shippingDiscountType: "mandatory",
      shippingDiscountRate: 0.2,
      shippingPromotedAmount: 15.9,
      netProfit: null
    })).toEqual({
      source: "Cotação oficial em cache",
      weight: "1.25 kg",
      discount: "obrigatório · 20% · R$ 15,90"
    });
  });
});

describe("unavailableScenarioMessage", () => {
  it("usa contexto neutro sem sugerir conexao de conta ML", () => {
    expect(unavailableScenarioMessage(null)).toBe(
      "contexto oficial insuficiente para esta cotação"
    );
  });
});

describe("deriveMlMarketPosition", () => {
  const selections = [24.9, 25.9, 27.9, 27.9, 28.9, 31.9].map(
    (lastCapturedPrice, index) => ({
      id: `selection-${index}`,
      mlItemId: `MLB${index}`,
      sellerId: null,
      catalogProductId: null,
      title: null,
      permalink: null,
      imageUrl: null,
      isActive: true,
      lastCapturedPrice,
      lastCapturedAt: null,
      lastCaptureStatus: "success"
    })
  );

  it("calcula diferenca acima e abaixo da media com base no preco simulado", () => {
    expect(deriveMlMarketPosition(30, selections)).toMatchObject({
      count: 6,
      min: 24.9,
      average: 27.9,
      max: 31.9,
      difference: 2.1,
      comparison: "above"
    });
    expect(deriveMlMarketPosition(26, selections)).toMatchObject({
      difference: -1.9,
      comparison: "below"
    });
  });

  it("considera diferenca de ate um centavo como igualdade", () => {
    expect(deriveMlMarketPosition(27.91, selections).comparison).toBe("equal");
    expect(deriveMlMarketPosition(27.92, selections).comparison).toBe("above");
  });

  it("aplica a tolerancia sobre a media bruta antes de arredondar a exibicao", () => {
    const fractionalAverage = [
      { ...selections[0], lastCapturedPrice: 27.9 },
      { ...selections[1], lastCapturedPrice: 27.91 }
    ];

    expect(deriveMlMarketPosition(27.92, fractionalAverage)).toMatchObject({
      average: 27.91,
      difference: 0.02,
      comparison: "above"
    });
  });

  it("ignora inativos e capturas ausentes e representa conjunto vazio", () => {
    expect(deriveMlMarketPosition(30, [
      { ...selections[0], isActive: false },
      { ...selections[1], lastCapturedPrice: null }
    ])).toEqual({
      count: 0,
      min: null,
      average: null,
      max: null,
      difference: null,
      differencePercent: null,
      comparison: "unavailable"
    });
  });
});
