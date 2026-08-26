import { beforeEach, describe, expect, it, vi } from "vitest";

const { quoteOfficialMlScenario } = vi.hoisted(() => ({
  quoteOfficialMlScenario: vi.fn()
}));
vi.mock("@/lib/ml-official-pricing-quote", () => ({
  quoteOfficialMlScenario
}));

import {
  calculateMlPricingScenario,
  calculateMlPricingScenarioForReceivable,
  evaluateMlPriceScenario,
  evaluateMlPriceScenarios
} from "@/lib/ml-pricing-scenarios";

const dimensions = {
  heightCm: 10,
  widthCm: 20,
  lengthCm: 30,
  weightG: 500
};

function quote(overrides: Record<string, unknown> = {}) {
  return {
    listingTypeId: "gold_special",
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    saleFeeAmount: 20,
    percentageFee: 10,
    fixedFeeAmount: 0,
    shippingCostAmount: 0,
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: 0,
    quoteSource: "official_api",
    quotedAt: "2026-07-26T12:00:00.000Z",
    missingContext: null,
    quoteMetadata: JSON.stringify({ source: "fixture" }),
    ...overrides
  };
}

function base(overrides: Record<string, unknown> = {}) {
  return {
    categoryId: "MLB123",
    listingTypeId: "gold_special",
    price: 200,
    cost: 100,
    taxPercent: 6,
    extraPercent: 2,
    extraFixedFee: 3,
    buyerFreeShipping: false,
    dimensions,
    sellerReputation: "verde",
    ...overrides
  };
}

describe("motor financeiro com cotacao oficial", () => {
  beforeEach(() => {
    quoteOfficialMlScenario.mockReset();
  });

  it("reproduz o delta financeiro do simulador oficial ao mudar o frete", async () => {
    quoteOfficialMlScenario
      .mockResolvedValueOnce(
        quote({
          saleFeeAmount: 11.9,
          percentageFee: 17,
          shippingCostAmount: 7.85,
          buyerFreeShipping: false
        })
      )
      .mockResolvedValueOnce(
        quote({
          saleFeeAmount: 11.9,
          percentageFee: 17,
          shippingCostAmount: 13.25,
          buyerFreeShipping: true
        })
      );

    const paid = await evaluateMlPriceScenario(
      base({
        price: 70,
        cost: 0,
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0,
        buyerFreeShipping: false
      }) as never
    );
    const free = await evaluateMlPriceScenario(
      base({
        price: 70,
        cost: 0,
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0,
        buyerFreeShipping: true
      }) as never
    );

    expect(paid).toMatchObject({
      shippingCostAmount: 7.85,
      netReceivable: 50.25,
      netProfit: 50.25,
      netMarginPercent: 71.79
    });
    expect(free).toMatchObject({
      shippingCostAmount: 13.25,
      netReceivable: 44.85,
      netProfit: 44.85,
      netMarginPercent: 64.07
    });
    expect(paid.netReceivable! - free.netReceivable!).toBeCloseTo(5.4, 2);
  });

  it("preserva valores iguais quando a API devolve o mesmo custo", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({ shippingCostAmount: 11.95 })
    );

    const paid = await evaluateMlPriceScenario(
      base({ buyerFreeShipping: false }) as never
    );
    const free = await evaluateMlPriceScenario(
      base({ buyerFreeShipping: true }) as never
    );

    expect(paid.shippingCostAmount).toBe(free.shippingCostAmount);
    expect(paid.netReceivable).toBe(free.netReceivable);
  });

  it("cota Classico e Premium separadamente e usa suas taxas oficiais", async () => {
    quoteOfficialMlScenario.mockImplementation(
      async (input: { listingTypeId: "gold_special" | "gold_pro" }) =>
        input.listingTypeId === "gold_special"
          ? quote({ listingTypeId: "gold_special", saleFeeAmount: 20, shippingCostAmount: 10 })
          : quote({ listingTypeId: "gold_pro", saleFeeAmount: 30, shippingCostAmount: 10 })
    );

    const scenarios = await evaluateMlPriceScenarios(
      base({ taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }) as never
    );

    expect(scenarios.map(({ listingTypeId, netProfit }) => ({ listingTypeId, netProfit })))
      .toEqual([
        { listingTypeId: "gold_special", netProfit: 70 },
        { listingTypeId: "gold_pro", netProfit: 60 }
      ]);
  });

  it("uma mudanca de preco gera uma nova cotacao oficial", async () => {
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number }) =>
        quote({ saleFeeAmount: input.price * 0.1, shippingCostAmount: 10 })
    );

    await evaluateMlPriceScenario(base({ price: 200 }) as never);
    await evaluateMlPriceScenario(base({ price: 250 }) as never);

    expect(quoteOfficialMlScenario).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ price: 200, sellerReputation: "verde" })
    );
    expect(quoteOfficialMlScenario).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ price: 250, sellerReputation: "verde" })
    );
  });

  it("desconta imposto e extras somente do lucro", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({ saleFeeAmount: 20, shippingCostAmount: 10 })
    );

    const withExpenses = await evaluateMlPriceScenario(base() as never);
    const withoutExpenses = await evaluateMlPriceScenario(
      base({ taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }) as never
    );

    expect(withExpenses).toMatchObject({
      netReceivable: 170,
      taxAmount: 12,
      extraFeeAmount: 7,
      netProfit: 51,
      netMarginPercent: 25.5
    });
    expect(withoutExpenses.netReceivable).toBe(170);
    expect(withoutExpenses.netProfit).toBe(70);
  });

  it("nao soma novamente a taxa fixa ja incluida em sale_fee_amount", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({
        saleFeeAmount: 25,
        percentageFee: 10,
        fixedFeeAmount: 5,
        shippingCostAmount: 10
      })
    );

    const scenario = await evaluateMlPriceScenario(
      base({ taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }) as never
    );

    expect(scenario.netReceivable).toBe(165);
    expect(scenario.netProfit).toBe(65);
  });

  it("marca como indisponivel o cenario pago que a API tornou gratuito obrigatorio", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({
        buyerFreeShipping: false,
        mandatoryFreeShipping: true,
        shippingCostAmount: 18.5,
        shippingDiscountType: "mandatory"
      })
    );

    const scenario = await evaluateMlPriceScenario(
      base({ buyerFreeShipping: false }) as never
    );

    expect(scenario).toMatchObject({
      mandatoryFreeShipping: true,
      shippingCostAmount: 18.5,
      quoteConfidence: "unavailable",
      suggestedPrice: null,
      taxAmount: null,
      extraFeeAmount: null,
      netReceivable: null,
      netProfit: null,
      netMarginPercent: null
    });
    expect(scenario.missingContext).toContain("frete grátis obrigatório");
  });

  it("nao mata o cenario pago quando so a SEMENTE cai acima do piso de frete gratis obrigatorio", async () => {
    // Regressao real (varredura de mercado): a convergencia parte da mediana do
    // mercado (R$ 92,40), acima do piso do ML, e o veto na primeira cotacao
    // matava um cenario cujo preco-alvo (~R$ 37) fica bem abaixo do piso.
    quoteOfficialMlScenario.mockImplementation(async ({ price }: { price: number }) =>
      price >= 79
        ? quote({ mandatoryFreeShipping: true, saleFeeAmount: 12.94, shippingCostAmount: 13.85, shippingDiscountType: "mandatory" })
        : quote({ mandatoryFreeShipping: false, saleFeeAmount: 5.15, shippingCostAmount: 6.75 })
    );

    const scenario = await calculateMlPricingScenario(
      base({ initialPrice: 92.4, cost: 19, desiredMarginPercent: 10, extraPercent: 0, extraFixedFee: 0, buyerFreeShipping: false }) as never
    );

    expect(scenario.quoteConfidence).toBe("official");
    expect(scenario.mandatoryFreeShipping).toBe(false);
    expect(scenario.suggestedPrice).toBeLessThan(79);
    expect(scenario.netMarginPercent).toBeGreaterThanOrEqual(10);
  });

  it("nao chama a API nem inventa margem quando faltam dimensoes", async () => {
    const scenario = await evaluateMlPriceScenario(
      base({ dimensions: null, sellerReputation: "amarelo" }) as never
    );

    expect(quoteOfficialMlScenario).not.toHaveBeenCalled();
    expect(scenario).toMatchObject({
      quoteSource: "official_api",
      quoteConfidence: "unavailable",
      suggestedPrice: null,
      saleFeeAmount: null,
      shippingCostAmount: null,
      netReceivable: null,
      netProfit: null,
      netMarginPercent: null
    });
    expect(scenario.missingContext).toContain("dimensões");
    expect(JSON.parse(scenario.quoteMetadata).request).toMatchObject({
      categoryId: "MLB123",
      price: 200,
      sellerReputation: "amarelo",
      dimensions: null
    });
  });

  it("repassa a reputacao em toda iteracao e converge abaixo de um centavo", async () => {
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number; listingTypeId: string; buyerFreeShipping: boolean }) =>
        quote({
          listingTypeId: input.listingTypeId,
          buyerFreeShipping: input.buyerFreeShipping,
          saleFeeAmount: Number((input.price * 0.1).toFixed(2)),
          shippingCostAmount: 10
        })
    );

    const scenario = await calculateMlPricingScenario({
      ...base({
        sellerReputation: "laranja_vermelho",
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0,
        buyerFreeShipping: true
      }),
      initialPrice: 200,
      desiredMarginPercent: 20
    } as never);

    expect(scenario).toMatchObject({
      quoteConfidence: "official",
      suggestedPrice: 157.15,
      netMarginPercent: 20
    });
    expect(quoteOfficialMlScenario.mock.calls.length).toBeGreaterThan(1);
    for (const [request] of quoteOfficialMlScenario.mock.calls) {
      expect(request).toMatchObject({
        sellerReputation: "laranja_vermelho",
        buyerFreeShipping: true
      });
    }
    const quotedPrices = quoteOfficialMlScenario.mock.calls.map(
      ([request]) => request.price
    );
    expect(new Set(quotedPrices).size).toBeGreaterThan(1);
    expect(quotedPrices.at(-1)).toBe(scenario.suggestedPrice);
  });

  it("nao recomenda o ponto arredondado quando ele fica abaixo da margem alvo", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({ saleFeeAmount: 1.67, shippingCostAmount: 0 })
    );

    const scenario = await calculateMlPricingScenario({
      ...base({
        cost: 1.02,
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 14.51,
      desiredMarginPercent: 20
    } as never);

    expect(scenario.suggestedPrice).not.toBeNull();
    expect(scenario.netMarginPercent).toBeGreaterThanOrEqual(20);
  });

  it("compara a margem bruta antes de aceitar o percentual exibido arredondado", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({ saleFeeAmount: 0, shippingCostAmount: 0 })
    );

    const scenario = await calculateMlPricingScenario({
      ...base({
        cost: 79.98,
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 99.97,
      desiredMarginPercent: 20
    } as never);

    expect(scenario).toMatchObject({
      suggestedPrice: 99.98,
      netProfit: 20,
      netMarginPercent: 20
    });
    expect(scenario.netProfit! * 100).toBeGreaterThanOrEqual(
      scenario.suggestedPrice! * 20
    );
  });

  it("nao cota nem calcula margem ao avaliar uma categoria em branco", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({ saleFeeAmount: 0, shippingCostAmount: 0 })
    );

    const scenario = await evaluateMlPriceScenario(
      base({ categoryId: " \t " }) as never
    );

    expect(quoteOfficialMlScenario).not.toHaveBeenCalled();
    expect(scenario).toMatchObject({
      quoteConfidence: "unavailable",
      suggestedPrice: null,
      saleFeeAmount: null,
      shippingCostAmount: null,
      netReceivable: null,
      netProfit: null,
      netMarginPercent: null
    });
    expect(scenario.missingContext).toContain("categoria");
  });

  it("nao busca preco sugerido para uma categoria em branco", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({ saleFeeAmount: 0, shippingCostAmount: 0 })
    );

    const scenario = await calculateMlPricingScenario({
      ...base({ categoryId: "" }),
      initialPrice: 200,
      desiredMarginPercent: 20
    } as never);

    expect(quoteOfficialMlScenario).not.toHaveBeenCalled();
    expect(scenario).toMatchObject({
      quoteConfidence: "unavailable",
      suggestedPrice: null,
      netProfit: null,
      netMarginPercent: null
    });
    expect(scenario.missingContext).toContain("categoria");
  });

  it("preserva fonte e diagnosticos sem criar margem quando a cotacao falha", async () => {
    quoteOfficialMlScenario.mockResolvedValue(
      quote({
        saleFeeAmount: null,
        shippingCostAmount: null,
        billableWeightG: null,
        quoteSource: "official_api_cache",
        missingContext: "/sites/MLB/listing_prices: HTTP 503",
        quoteMetadata: JSON.stringify({ request: { sellerReputation: "verde" } })
      })
    );

    const scenario = await evaluateMlPriceScenario(base() as never);

    expect(scenario).toMatchObject({
      quoteSource: "official_api_cache",
      quoteConfidence: "unavailable",
      missingContext: "/sites/MLB/listing_prices: HTTP 503",
      suggestedPrice: null,
      netReceivable: null,
      netProfit: null,
      netMarginPercent: null
    });
    expect(JSON.parse(scenario.quoteMetadata)).toEqual({
      request: { sellerReputation: "verde" }
    });
  });

  it("resolve ciclo de preco (degrau de frete) pelo maior preco do ciclo", async () => {
    // shippingCostAmount tem um degrau exatamente em R$200: isso faz o preco
    // alternar pra sempre entre R$120 e R$220, sem nunca fechar a margem EXATA.
    // Como a margem desejada e piso, o maior preco do ciclo (R$220) atende - e
    // e ele que sai, em vez de o produto ficar sem preco.
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number }) =>
        quote({
          saleFeeAmount: 20,
          shippingCostAmount: input.price >= 200 ? 0 : 100
        })
    );

    const scenario = await calculateMlPricingScenario({
      ...base({
        cost: 100,
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 200,
      desiredMarginPercent: 0
    } as never);

    // R$200 -> R$120 -> R$220 -> repete R$120: o ciclo ainda termina no maior
    // preco. O refinamento adicional comprova a fronteira em centavos, sem fazer
    // uma varredura linear de toda a janela de R$100.
    expect(quoteOfficialMlScenario.mock.calls.length).toBeLessThanOrEqual(16);
    expect(scenario).toMatchObject({
      quoteConfidence: "official",
      suggestedPrice: 220,
      netProfit: 100
    });
    expect(scenario.missingContext).toBeNull();
  });

  it("guarda no quoteMetadata os precos que cotou, sem perder o request/quote", async () => {
    // A planilha usa esses pontos pra fazer frete e taxa fixa reagirem ao preco
    // (ver spec de frete-por-faixa) - sao cotacoes que a convergencia ja pagou.
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number }) =>
        quote({
          saleFeeAmount: Number((input.price * 0.1).toFixed(2)),
          shippingCostAmount: input.price >= 150 ? 21.35 : 24.96
        })
    );

    const scenario = await calculateMlPricingScenario({
      ...base({ cost: 76, taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }),
      initialPrice: 169,
      desiredMarginPercent: 15
    } as never);

    const metadata = JSON.parse(scenario.quoteMetadata);
    expect(metadata.source).toBe("fixture"); // o que ja estava la continua la
    expect(metadata.path.length).toBeGreaterThan(1);
    expect(metadata.path[0]).toEqual({
      price: 169, saleFeeAmount: 16.9, fixedFeeAmount: 0, shippingCostAmount: 21.35
    });
    // Cotou os dois lados do degrau de R$150 - e disso que a planilha precisa.
    const fretes = new Set(metadata.path.map((point: { shippingCostAmount: number }) => point.shippingCostAmount));
    expect(fretes).toEqual(new Set([21.35, 24.96]));
  });

  it("confirma os dois centavos adjacentes na fronteira do degrau", async () => {
    // Caso real (BMC, Bermuda, MLB188064, Classico): a convergencia cotou
    // R$158,52 a 12% e R$148,76 a 14%, deixando quase R$10 de incerteza. A
    // fronteira de verdade e R$150 - conferido ao vivo na API do ML. Sem
    // confirmar, a planilha divergia da tela em qualquer preco no meio da janela.
    const precos: number[] = [];
    quoteOfficialMlScenario.mockImplementation(async (input: { price: number }) => {
      precos.push(input.price);
      const taxa = input.price >= 150 ? 0.12 : 0.14;
      return quote({
        saleFeeAmount: Number((input.price * taxa).toFixed(2)),
        shippingCostAmount: input.price >= 150 ? 21.35 : 19.05
      });
    });

    const scenario = await calculateMlPricingScenario({
      ...base({ cost: 76.69, taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }),
      initialPrice: 189,
      desiredMarginPercent: 20
    } as never);

    const path = JSON.parse(scenario.quoteMetadata).path as { price: number }[];
    // Cotou os dois lados exatos da fronteira, e nao so os pontos por onde a
    // convergencia passou.
    expect(precos).toContain(150);
    expect(precos).toContain(149.99);
    expect(path.map((point) => point.price)).toEqual(expect.arrayContaining([150, 149.99]));
  });

  it("continua refinando quando o primeiro preco redondo nao atravessa a fronteira", async () => {
    quoteOfficialMlScenario.mockImplementation(async (input: { price: number }) => {
      const taxa = input.price >= 151 ? 0.12 : 0.14;
      return quote({
        saleFeeAmount: Number((input.price * taxa).toFixed(2)),
        shippingCostAmount: input.price >= 151 ? 21.35 : 19.05
      });
    });

    const scenario = await calculateMlPricingScenario({
      ...base({ cost: 76.69, taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }),
      initialPrice: 189,
      desiredMarginPercent: 20
    } as never);

    const prices = (JSON.parse(scenario.quoteMetadata).path as Array<{ price: number }>).map((point) => point.price);
    expect(prices).toEqual(expect.arrayContaining([151, 150.99]));
  });

  it("divide a janela quando encontra uma terceira faixa durante o refinamento", async () => {
    quoteOfficialMlScenario.mockImplementation(async (input: { price: number }) => {
      const taxa = input.price >= 175 ? 0.1 : input.price >= 150 ? 0.12 : 0.14;
      const shippingCostAmount = input.price >= 175 ? 25 : input.price >= 150 ? 21 : 19;
      return quote({ saleFeeAmount: Number((input.price * taxa).toFixed(2)), shippingCostAmount });
    });

    const scenario = await calculateMlPricingScenario({
      ...base({ cost: 76.69, taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }),
      initialPrice: 189,
      desiredMarginPercent: 20
    } as never);

    const prices = (JSON.parse(scenario.quoteMetadata).path as Array<{ price: number }>).map((point) => point.price);
    expect(prices).toEqual(expect.arrayContaining([149.99, 150, 174.99, 175]));
  });

  it("so reutiliza frete fixado no mesmo preco em que ele foi cotado", async () => {
    quoteOfficialMlScenario.mockImplementation(async (input: { price: number }) =>
      quote({
        saleFeeAmount: Number((input.price * 0.1).toFixed(2)),
        shippingCostAmount: input.price >= 150 ? 10 : 20
      })
    );

    await calculateMlPricingScenario({
      ...base({ cost: 76, taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }),
      initialPrice: 169,
      desiredMarginPercent: 15,
      pinnedShipping: { quotedPrice: 169, shippingCostAmount: 10 }
    } as never);

    const inputs = quoteOfficialMlScenario.mock.calls.map(([input]) => input as { price: number; pinnedShipping?: unknown });
    expect(inputs.find((input) => input.price === 169)?.pinnedShipping).toBeTruthy();
    expect(inputs.filter((input) => input.price !== 169).every((input) => !input.pinnedShipping)).toBe(true);
  });

  it("nao gasta cotacao com produto que nao tem degrau nenhum", async () => {
    quoteOfficialMlScenario.mockImplementation(async (input: { price: number }) =>
      quote({ saleFeeAmount: Number((input.price * 0.12).toFixed(2)), shippingCostAmount: 21.35 })
    );
    const antes = quoteOfficialMlScenario.mock.calls.length;
    await calculateMlPricingScenario({
      ...base({ cost: 76.69, taxPercent: 0, extraPercent: 0, extraFixedFee: 0 }),
      initialPrice: 189,
      desiredMarginPercent: 20
    } as never);
    const precos = quoteOfficialMlScenario.mock.calls.slice(antes).map((c: any[]) => c[0].price);
    expect(precos).not.toContain(150);
    expect(precos).not.toContain(149.99);
  });

  it("resolve o ciclo do degrau de R$150 do ML (regressao Fellas, bones Premium)", async () => {
    // Caso real de producao (projeto Fellas, 5 bones, rodada de 2026-08-26):
    // custo R$76, margem desejada 15%, imposto 6%, Premium. O frete que o
    // vendedor paga cai de R$24,96 pra R$21,35 a partir de R$150, e por isso o
    // preco alternava pra sempre entre R$147,76 e R$150,46 - os 5 produtos
    // ficavam sem preco. R$150,46 fecha 16,8%, acima do piso de 15%.
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number }) =>
        quote({
          listingTypeId: "gold_pro",
          buyerFreeShipping: true,
          mandatoryFreeShipping: true,
          percentageFee: 12.5,
          saleFeeAmount: Number((input.price * 0.125).toFixed(2)),
          shippingCostAmount: input.price >= 150 ? 21.35 : 24.96
        })
    );

    const scenario = await calculateMlPricingScenario({
      ...base({
        listingTypeId: "gold_pro",
        cost: 76,
        taxPercent: 6,
        extraPercent: 0,
        extraFixedFee: 0,
        buyerFreeShipping: true
      }),
      initialPrice: 169,
      desiredMarginPercent: 15
    } as never);

    expect(scenario.quoteConfidence).toBe("official");
    expect(scenario.suggestedPrice).toBe(150.46);
    expect(scenario.netMarginPercent).toBeGreaterThanOrEqual(15);
  });

  it("aguenta convergencia lenta que precisa de mais de 10 chamadas (regressao Premium/ML)", async () => {
    // Reproduz o caso real: Kit 2 Blusas Termicas (Mega10) com listing_type
    // Premium convergia so na 11a chamada, mas o teto antigo de 10
    // cortava a busca um passo antes de fechar a margem no centavo certo.
    let calls = 0;
    quoteOfficialMlScenario.mockImplementation(async () => {
      calls += 1;
      // Aproxima devagar de saleFeeAmount=12.65 - precisa de 11 chamadas
      // pra estabilizar no centavo, como no caso real observado.
      const saleFeeAmount = Math.min(12.65, 10 + calls * 0.3);
      return quote({ saleFeeAmount, shippingCostAmount: 8.05 });
    });

    const scenario = await calculateMlPricingScenario({
      ...base({
        cost: 33.5,
        taxPercent: 3,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 59.9,
      desiredMarginPercent: 22
    } as never);

    expect(quoteOfficialMlScenario.mock.calls.length).toBeGreaterThan(10);
    expect(scenario.quoteConfidence).toBe("official");
    expect(scenario.suggestedPrice).not.toBeNull();
    expect(scenario.netMarginPercent).toBeGreaterThanOrEqual(22);
  });

  it("encerra apos o teto de iteracoes sem expor uma margem falsa quando nunca converge nem cicla", async () => {
    // saleFeeAmount cresce um pouco a cada chamada pra sempre, sem nunca
    // estabilizar nem repetir um preco ja visto - garante que o teto
    // continua sendo o limite final de seguranca.
    let calls = 0;
    quoteOfficialMlScenario.mockImplementation(async () => {
      calls += 1;
      return quote({ saleFeeAmount: 10 + calls, shippingCostAmount: 0 });
    });

    const scenario = await calculateMlPricingScenario({
      ...base({
        cost: 100,
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 200,
      desiredMarginPercent: 0
    } as never);

    expect(scenario.quoteConfidence).toBe("unavailable");
    expect(scenario.suggestedPrice).toBeNull();
    expect(scenario.missingContext).toContain("iterações");
  });

  it("resolve o preco minimo que atinge o valor liquido desejado (convergencia)", async () => {
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number; listingTypeId: string; buyerFreeShipping: boolean }) =>
        quote({
          listingTypeId: input.listingTypeId,
          buyerFreeShipping: input.buyerFreeShipping,
          saleFeeAmount: Number((input.price * 0.1).toFixed(2)),
          shippingCostAmount: 10
        })
    );

    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0,
        buyerFreeShipping: true
      }),
      initialPrice: 200,
      desiredNetReceivable: 134
    } as never);

    expect(scenario).toMatchObject({
      quoteConfidence: "official",
      suggestedPrice: 160,
      netReceivable: 134
    });
    expect(quoteOfficialMlScenario.mock.calls.length).toBeGreaterThan(1);
  });

  it("no modo recebivel, o ponto de convergencia sempre bate exato (nunca precisa da fase de ajuste de 1 centavo)", async () => {
    // Diferente do modo margem (onde o termo price*margem%/100 nao e
    // pre-arredondado, exigindo a fase de ajuste de 1 centavo pra corrigir
    // residuo fracionario), o modo recebivel nunca tem esse residuo: dentro
    // de uma iteracao, nextPrice = alvo + taxas e netReceivable = preco -
    // taxas usam as MESMAS taxas da mesma cotacao - quando o ponto fixo
    // estabiliza (nextPrice == price), o recebivel sempre bate exatamente
    // no alvo por construcao algebrica, nunca fica abaixo. A fase
    // compartilhada de ajuste (checkingRoundedFloor) continua existindo no
    // nucleo (usada pelo modo margem) mas e estruturalmente inalcancavel
    // pelo modo recebivel - nao e um bug, e nunca precisa ser.
    quoteOfficialMlScenario.mockResolvedValue(
      quote({ saleFeeAmount: 1.67, shippingCostAmount: 0 })
    );

    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 14.51,
      desiredNetReceivable: 12.84
    } as never);

    expect(scenario.suggestedPrice).not.toBeNull();
    expect(scenario.netReceivable).toBe(12.84);
    expect(quoteOfficialMlScenario).toHaveBeenCalledTimes(1);
  });

  it("com imposto e taxa extra (taxPercent/extraPercent > 0), o recebivel liquido de VERDADE (netReceivable menos imposto e taxa extra) atinge o valor desejado - nao so o netReceivable bruto", async () => {
    // netReceivable (definido em evaluateQuote) so subtrai comissao + frete,
    // nao imposto/taxa extra - o criterio de parada precisa comparar o que o
    // vendedor realmente leva pra casa (netReceivable - taxAmount -
    // extraFeeAmount), senao a fase de ajuste por centavo pode aceitar um
    // preco cujo recebivel de verdade fica abaixo do valor digitado.
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number; listingTypeId: string; buyerFreeShipping: boolean }) =>
        quote({
          listingTypeId: input.listingTypeId,
          buyerFreeShipping: input.buyerFreeShipping,
          saleFeeAmount: Number((input.price * 0.1).toFixed(2)),
          shippingCostAmount: 10
        })
    );

    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({
        taxPercent: 6,
        extraPercent: 2,
        extraFixedFee: 1,
        buyerFreeShipping: true
      }),
      initialPrice: 200,
      desiredNetReceivable: 134
    } as never);

    expect(scenario.quoteConfidence).toBe("official");
    expect(scenario.suggestedPrice).not.toBeNull();
    const trueTakeHomeCents = Math.round(
      (scenario.netReceivable! - scenario.taxAmount! - scenario.extraFeeAmount!) * 100
    );
    expect(trueTakeHomeCents).toBeGreaterThanOrEqual(13_400);
  });

  it("resolve ciclo de preco pelo maior preco do ciclo tambem no alvo de recebivel", async () => {
    // Mesmo degrau de frete em R$200 usado no teste equivalente de margem -
    // faz o preco alternar pra sempre entre R$120 e R$220.
    quoteOfficialMlScenario.mockImplementation(
      async (input: { price: number }) =>
        quote({
          saleFeeAmount: 20,
          shippingCostAmount: input.price >= 200 ? 0 : 100
        })
    );

    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({
        taxPercent: 0,
        extraPercent: 0,
        extraFixedFee: 0
      }),
      initialPrice: 200,
      // Precisa ser 100 (nao 500) pra reproduzir o mesmo ciclo R$120/R$220
      // do teste equivalente de margem: nextPrice = desiredNetReceivable +
      // saleFee(20) + shippingCost(0 ou 100) - com 500 o preco nunca
      // desce abaixo do degrau de R$200 e converge normalmente.
      desiredNetReceivable: 100
    } as never);

    // Mesma regra da margem: no maior preco do ciclo o recebivel ja cobre o
    // alvo, entao sai preco em vez de erro. O quanto ele passa do alvo e
    // limitado pela largura do degrau - aqui o degrau e um R$100 artificial,
    // no ML real os dois lados do ciclo ficam a poucos reais um do outro.
    expect(scenario).toMatchObject({
      quoteConfidence: "official",
      suggestedPrice: 220,
      netReceivable: 200
    });
    expect(scenario.missingContext).toBeNull();
  });

  it("nao cota nem resolve recebivel para uma categoria em branco", async () => {
    const scenario = await calculateMlPricingScenarioForReceivable({
      ...base({ categoryId: " " }),
      initialPrice: 200,
      desiredNetReceivable: 100
    } as never);

    expect(quoteOfficialMlScenario).not.toHaveBeenCalled();
    expect(scenario).toMatchObject({
      quoteConfidence: "unavailable",
      suggestedPrice: null,
      netReceivable: null
    });
    expect(scenario.missingContext).toContain("categoria");
  });
});
