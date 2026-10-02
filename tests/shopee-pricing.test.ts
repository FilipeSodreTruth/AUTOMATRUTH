import { describe, expect, it } from "vitest";

import {
  MAX_MARKETPLACE_PRICE_CENTS,
  calculateMarginBps,
  roundBasisPointsAmount
} from "@/lib/marketplace-pricing";
import {
  SHOPEE_POLICY_VERSION,
  calculateShopeeFees,
  evaluateShopeePrice,
  findMinimumShopeePrice,
  findShopeePriceForReceivable
} from "@/lib/shopee-pricing";

describe("tarifas Shopee 2026", () => {
  it.each([
    {
      priceCents: 799,
      percentBps: 2_000,
      percentFeeCents: 160,
      fixedFeeCents: 400,
      pixSubsidyBps: 0
    },
    {
      priceCents: 800,
      percentBps: 2_000,
      percentFeeCents: 160,
      fixedFeeCents: 450,
      pixSubsidyBps: 0
    },
    {
      priceCents: 7_999,
      percentBps: 2_000,
      percentFeeCents: 1_600,
      fixedFeeCents: 450,
      pixSubsidyBps: 0
    },
    {
      priceCents: 8_000,
      percentBps: 1_400,
      percentFeeCents: 1_120,
      fixedFeeCents: 1_600,
      pixSubsidyBps: 500
    },
    {
      priceCents: 9_999,
      percentBps: 1_400,
      percentFeeCents: 1_400,
      fixedFeeCents: 1_600,
      pixSubsidyBps: 500
    },
    {
      priceCents: 10_000,
      percentBps: 1_400,
      percentFeeCents: 1_400,
      fixedFeeCents: 2_000,
      pixSubsidyBps: 500
    },
    {
      priceCents: 19_999,
      percentBps: 1_400,
      percentFeeCents: 2_800,
      fixedFeeCents: 2_000,
      pixSubsidyBps: 500
    },
    {
      priceCents: 20_000,
      percentBps: 1_400,
      percentFeeCents: 2_800,
      fixedFeeCents: 2_600,
      pixSubsidyBps: 500
    },
    {
      priceCents: 49_999,
      percentBps: 1_400,
      percentFeeCents: 7_000,
      fixedFeeCents: 2_600,
      pixSubsidyBps: 500
    },
    {
      priceCents: 50_000,
      percentBps: 1_400,
      percentFeeCents: 7_000,
      fixedFeeCents: 2_600,
      pixSubsidyBps: 800
    }
  ])(
    "aplica a faixa correta em $priceCents centavos",
    ({
      priceCents,
      percentBps,
      percentFeeCents,
      fixedFeeCents,
      pixSubsidyBps
    }) => {
      expect(calculateShopeeFees({ priceCents, sellerType: "cnpj" }))
        .toMatchObject({
          percentBps,
          percentFeeCents,
          fixedFeeCents,
          cpfExtraCents: 0,
          totalFeeCents:
            percentFeeCents + fixedFeeCents,
          pixSubsidyBps
        });
    }
  );

  it("arredonda metade do preço abaixo de R$ 8,00 em centavos", () => {
    expect(
      calculateShopeeFees({ priceCents: 797, sellerType: "cnpj" })
        .fixedFeeCents
    ).toBe(399);
    expect(
      calculateShopeeFees({ priceCents: 799, sellerType: "cnpj" })
        .fixedFeeCents
    ).toBe(400);
  });

  it.each([
    { priceCents: 800, want: 200 },
    { priceCents: 1_000, want: 250 },
    { priceCents: 1_200, want: 300 },
    { priceCents: 2_000, want: 300 }
  ])(
    "aplica o adicional regressivo de CPF acima de 450 a $priceCents",
    ({ priceCents, want }) => {
      expect(
        calculateShopeeFees({
          priceCents,
          sellerType: "cpf_over_450"
        }).cpfExtraCents
      ).toBe(want);
    }
  );

  it("não acrescenta adicional para CPF com até 450 pedidos", () => {
    expect(
      calculateShopeeFees({
        priceCents: 10_000,
        sellerType: "cpf_under_450"
      }).cpfExtraCents
    ).toBe(0);
  });

  it("usa CNPJ como tipo de vendedor padrão nas tarifas", () => {
    expect(calculateShopeeFees({ priceCents: 10_000 })).toEqual(
      calculateShopeeFees({
        priceCents: 10_000,
        sellerType: "cnpj"
      })
    );
  });
});

describe("cenário Shopee", () => {
  it("calcula comissão de R$ 34,00 para preço de R$ 100,00", () => {
    const scenario = evaluateShopeePrice({
      priceCents: 10_000,
      costCents: 4_000,
      sellerType: "cnpj"
    });

    expect(scenario).toMatchObject({
      fees: {
        percentFeeCents: 1_400,
        fixedFeeCents: 2_000,
        totalFeeCents: 3_400
      },
      totalDeductionsCents: 3_400,
      netReceivableCents: 6_600,
      profitCents: 2_600,
      marginBps: 2_600,
      policyVersion: SHOPEE_POLICY_VERSION
    });
  });

  it("arredonda cada encargo antes de somá-los", () => {
    const scenario = evaluateShopeePrice({
      priceCents: 8_001,
      costCents: 1_000,
      sellerType: "cnpj",
      taxBps: 625,
      extraPercentBps: 125,
      extraFixedCents: 37,
      sellerShippingCostCents: 99
    });

    expect(scenario).toMatchObject({
      taxCents: 500,
      extraPercentCents: 100,
      extraFixedCents: 37,
      sellerShippingCostCents: 99,
      totalDeductionsCents: 3_456,
      netReceivableCents: 4_545,
      profitCents: 3_545,
      marginBps: 4_431
    });
  });

  it("mostra o subsídio Pix sem reduzir o líquido do vendedor", () => {
    const belowPix = evaluateShopeePrice({
      priceCents: 7_999,
      costCents: 0,
      sellerType: "cnpj"
    });
    const withPix = evaluateShopeePrice({
      priceCents: 8_000,
      costCents: 0,
      sellerType: "cnpj"
    });

    expect(belowPix.fees.pixSubsidyBps).toBe(0);
    expect(withPix.fees.pixSubsidyBps).toBe(500);
    expect(withPix.netReceivableCents).toBe(
      withPix.priceCents - withPix.fees.totalFeeCents
    );
  });

  it("mantém margem negativa inteira quando o custo supera o preço", () => {
    const scenario = evaluateShopeePrice({
      priceCents: 1_000,
      costCents: 2_000,
      sellerType: "cnpj"
    });

    expect(scenario.profitCents).toBe(-1_650);
    expect(scenario.marginBps).toBe(-16_500);
    expect(Number.isNaN(scenario.marginBps)).toBe(false);
  });

  it("usa CNPJ como tipo de vendedor padrão no cenário", () => {
    const withoutSellerType = evaluateShopeePrice({
      priceCents: 10_000,
      costCents: 4_000
    });
    const cnpj = evaluateShopeePrice({
      priceCents: 10_000,
      costCents: 4_000,
      sellerType: "cnpj"
    });

    expect(withoutSellerType).toEqual(cnpj);
  });
});

describe("preço mínimo Shopee", () => {
  it("retorna o menor centavo que atinge a margem desejada", () => {
    const input = {
      costCents: 5_000,
      sellerType: "cnpj" as const,
      desiredMarginBps: 2_000
    };

    const recommended = findMinimumShopeePrice(input);
    const previous = evaluateShopeePrice({
      priceCents: recommended.priceCents - 1,
      costCents: input.costCents,
      sellerType: input.sellerType
    });

    expect(recommended.priceCents).toBe(10_606);
    expect(recommended.marginBps).toBeGreaterThanOrEqual(2_000);
    expect(previous.marginBps).toBeLessThan(2_000);
  });

  it("acha solução anterior mesmo quando uma faixa posterior volta a reduzir a margem", () => {
    const input = {
      costCents: 300,
      sellerType: "cnpj" as const,
      desiredMarginBps: 500
    };

    const recommended = findMinimumShopeePrice(input);

    expect(recommended.priceCents).toBe(1_000);
    expect(recommended.marginBps).toBe(500);
    expect(
      evaluateShopeePrice({
        priceCents: recommended.priceCents - 1,
        costCents: input.costCents,
        sellerType: input.sellerType
      }).marginBps
    ).toBeLessThan(500);
  });

  it("respeita o preço mínimo informado", () => {
    const recommended = findMinimumShopeePrice({
      costCents: 0,
      sellerType: "cnpj",
      desiredMarginBps: 0,
      minimumPriceCents: 12_345
    });

    expect(recommended.priceCents).toBe(12_345);
  });

  it("falha explicitamente quando os encargos tornam a meta inalcançável", () => {
    expect(() =>
      findMinimumShopeePrice({
        costCents: 0,
        sellerType: "cnpj",
        taxBps: 9_000,
        desiredMarginBps: 2_000
      })
    ).toThrow(
      `Margem de 2000 bps inalcançável até ${MAX_MARKETPLACE_PRICE_CENTS} centavos`
    );
  });

  it("garante o menor centavo mesmo com oscilações de arredondamento maiores que 32 centavos", () => {
    const input = {
      costCents: 300,
      sellerType: "cnpj" as const,
      taxBps: 99,
      extraPercentBps: 125,
      desiredMarginBps: 8_000
    };

    const recommended = findMinimumShopeePrice(input);
    const previous = evaluateShopeePrice({
      priceCents: recommended.priceCents - 1,
      costCents: input.costCents,
      sellerType: input.sellerType,
      taxBps: input.taxBps,
      extraPercentBps: input.extraPercentBps
    });

    expect(recommended.priceCents).toBe(76_996);
    expect(recommended.marginBps).toBe(8_000);
    expect(previous.marginBps).toBe(7_999);
  });

  it("usa CNPJ como tipo de vendedor padrão na busca", () => {
    const withoutSellerType = findMinimumShopeePrice({
      costCents: 5_000,
      desiredMarginBps: 2_000
    });
    const cnpj = findMinimumShopeePrice({
      costCents: 5_000,
      sellerType: "cnpj",
      desiredMarginBps: 2_000
    });

    expect(withoutSellerType).toEqual(cnpj);
  });
});

describe("helpers monetários comuns", () => {
  it("arredonda valores por basis points sem usar reais fracionários", () => {
    expect(roundBasisPointsAmount(7_999, 1_400)).toBe(1_120);
    expect(calculateMarginBps(-1_600, 1_000)).toBe(-16_000);
  });
});

describe("findShopeePriceForReceivable", () => {
  it("resolve o menor preco cujo recebivel liquido atinge o alvo (cnpj)", () => {
    const scenario = findShopeePriceForReceivable({
      costCents: 0,
      sellerType: "cnpj",
      desiredNetReceivableCents: 5_000
    });

    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(5_000);
    const oneCentLess = evaluateShopeePrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0,
      sellerType: "cnpj"
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(5_000);
  });

  it("considera frete do vendedor e taxa extra do cpf_over_450 no calculo", () => {
    const scenario = findShopeePriceForReceivable({
      costCents: 0,
      sellerType: "cpf_over_450",
      desiredNetReceivableCents: 3_000,
      sellerShippingCostCents: 500
    });

    expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(3_000);
    const oneCentLess = evaluateShopeePrice({
      priceCents: scenario.priceCents - 1,
      costCents: 0,
      sellerType: "cpf_over_450",
      sellerShippingCostCents: 500
    });
    expect(oneCentLess.netReceivableCents).toBeLessThan(3_000);
  });

  it("varre varios alvos representativos nas 6 faixas e sempre confirma minimalidade", () => {
    const targets = [300, 700, 1_000, 1_500, 5_000, 7_500, 9_000, 15_000, 25_000, 50_000];
    for (const target of targets) {
      const scenario = findShopeePriceForReceivable({
        costCents: 0,
        sellerType: "cnpj",
        desiredNetReceivableCents: target
      });
      expect(scenario.netReceivableCents).toBeGreaterThanOrEqual(target);
      const oneCentLess = evaluateShopeePrice({
        priceCents: scenario.priceCents - 1,
        costCents: 0,
        sellerType: "cnpj"
      });
      expect(oneCentLess.netReceivableCents).toBeLessThan(target);
    }
  });

  it("respeita minimumPriceCents quando informado", () => {
    const scenario = findShopeePriceForReceivable({
      costCents: 0,
      sellerType: "cnpj",
      desiredNetReceivableCents: 200,
      minimumPriceCents: 2_000
    });

    expect(scenario.priceCents).toBeGreaterThanOrEqual(2_000);
  });
});
