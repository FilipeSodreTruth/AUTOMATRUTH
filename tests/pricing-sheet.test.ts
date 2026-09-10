import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow, latestResultPerProduct,
  SHOPEE_BANNER, SHOPEE_HIDDEN_COLUMNS
} from "@/lib/pricing-sheet";
import {
  calculateShopeeFees, evaluateShopeePrice, findMinimumShopeePrice, shopeeFeeBands
} from "@/lib/shopee-pricing";

const round2 = (value: number) => Number(value.toFixed(2));

// Indice de cada coluna na planilha (1-based), pra os testes nao dependerem de
// contar coluna na mao toda vez que uma nova entra.
const COL = {
  sku: 1, nome: 2, categoria: 3, cenario: 4, custo: 5, comissao: 6, taxaFixa: 7,
  frete: 8, imposto: 9, extraPct: 10, extraFixo: 11, preco: 12, taxas: 13,
  recebe: 14, lucro: 15, margem: 16, margemDesejada: 17, alvo: 18,
  concMin: 19, concMed: 20, concMax: 21
};

const ML = {
  sku: "SKU-1",
  productName: "Produto ML",
  status: "ok",
  error: null,
  cost: 50,
  suggestedPrice: 100,
  marketplaceFeeAmount: 12,
  fixedFeeAmount: 2,
  shippingCostAmount: 8,
  taxPercent: 0,
  extraPercent: 0,
  extraFixedFee: 0,
  competitorAverage: 90,
  competitorMin: 80,
  competitorMax: 155,
  competitorCount: 3,
  desiredMarginPercent: 20,
  competitivenessStatus: "ok"
};

describe("buildMlSheetRow", () => {
  it("quebra a taxa congelada em comissao% + taxa fixa, pra planilha reagir ao preco", () => {
    // 12 de taxa total, 2 fixa => 10 variaveis sobre 100 = 10%
    expect(buildMlSheetRow(ML)).toEqual({
      sku: "SKU-1",
      name: "Produto ML",
      cost: 50,
      price: 100,
      commissionRate: 0.1,
      fixedFee: 2,
      shipping: 8,
      taxRate: 0,
      extraRate: 0,
      extraFixedFee: 0,
      desiredMarginRate: 0.2,
      competitorMin: 80,
      competitorAverage: 90,
      competitorMax: 155,
      segments: [],
      scenarios: [],
      selectedScenario: null,
      scenarioNote: null,
      categoryLabel: null,
      categoryConfirmed: true,
      categoryNote: null
    });
  });
});

describe("buildShopeeSheetRow / buildTikTokSheetRow", () => {
  const base = {
    sku: "SKU-2",
    productName: "Produto Shopee",
    cost: 50,
    suggestedPrice: 100,
    marketplaceFeeAmount: 20,
    fixedFeeAmount: 4,
    shippingCostAmount: 0,
    taxPercent: 5,
    extraPercent: 0,
    extraFixedFee: 0,
    rawMarketplaceFee: null,
    desiredMarginPercent: 20
  };

  it("TikTok: taxa variavel + taxa fixa viram comissao% sobre o preco", () => {
    expect(buildTikTokSheetRow(base)).toMatchObject({ commissionRate: 0.2, fixedFee: 4, taxRate: 0.05 });
  });

  it("breakdown salvo em rawMarketplaceFee manda sobre os campos soltos", () => {
    const row = buildTikTokSheetRow({ ...base, rawMarketplaceFee: JSON.stringify({ totalFeeCents: 3000 }) });
    expect(row.commissionRate).toBe(0.26); // (30 - 4) / 100
  });

  it("sem preco sugerido, a linha vem sem comissao (e sem formula na planilha)", () => {
    const row = buildShopeeSheetRow({ ...base, suggestedPrice: null, cost: null });
    expect(row.commissionRate).toBeNull();
  });
});

describe("Shopee: comissao e taxa fixa pela tabela de faixas", () => {
  const SHOPEE = {
    sku: "S1", productName: "Produto Shopee", cost: 50, suggestedPrice: 100,
    marketplaceFeeAmount: 14, fixedFeeAmount: 20, shippingCostAmount: 3, taxPercent: 5,
    extraPercent: 0, extraFixedFee: 0, rawMarketplaceFee: null, desiredMarginPercent: 20
  };

  it.each(["cnpj", "cpf_over_450"] as const)("tabela de faixas bate com calculateShopeeFees ate R$300 (%s)", (sellerType) => {
    const bands = shopeeFeeBands(sellerType);
    const divergentes: number[] = [];
    for (let cents = 1; cents <= 30_000; cents++) {
      const band = [...bands].reverse().find((item) => cents / 100 >= item.threshold)!;
      const planilha = Math.round(cents * band.commissionRate) + Math.round(band.fixedFee * 100);
      if (Math.abs(planilha - calculateShopeeFees({ priceCents: cents, sellerType }).totalFeeCents) > 1) divergentes.push(cents);
    }
    expect(divergentes).toEqual([]);
  });

  it("comissao e taxa fixa viram IF pela faixa, com a faixa mais alta por fora", () => {
    const linha = addPricingSheet(new ExcelJS.Workbook(), "Shopee", [buildShopeeSheetRow(SHOPEE)]).getRow(3);
    expect(linha.getCell(COL.taxaFixa).value).toEqual({
      formula: "IF($L3>=200,26,IF($L3>=100,20,IF($L3>=80,16,IF($L3>=8,4,0))))",
      result: 20
    });
    expect((linha.getCell(COL.comissao).value as { result: number }).result).toBe(0.14);
    expect(linha.getCell(COL.frete).value).toBe(3);
  });

  it("no preco salvo, o lucro da planilha e o mesmo da tela", () => {
    const linha = addPricingSheet(new ExcelJS.Workbook(), "Shopee", [buildShopeeSheetRow(SHOPEE)]).getRow(3);
    const tela = evaluateShopeePrice({ priceCents: 10_000, costCents: 5_000, taxBps: 500, sellerShippingCostCents: 300 });
    expect((linha.getCell(COL.lucro).value as { result: number }).result).toBe(tela.profitCents / 100);
  });

  it("preco-alvo cai na faixa certa, bate com o motor e acompanha o frete editado", () => {
    const alvo = addPricingSheet(new ExcelJS.Workbook(), "Shopee", [buildShopeeSheetRow(SHOPEE)])
      .getRow(3).getCell(COL.alvo).value as { formula: string; result: number };
    const motor = findMinimumShopeePrice({ costCents: 5_000, taxBps: 500, sellerShippingCostCents: 300, desiredMarginBps: 2_000 });
    expect(Math.abs(Math.round(alvo.result * 100) - motor.priceCents)).toBeLessThanOrEqual(1);
    expect(alvo.formula).toContain("+$H3)/(1-0.140000-$I3-$J3-$Q3)");
  });

  it("aba Shopee esconde cenario, categoria e frete sem mudar a letra das formulas", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Shopee", [buildShopeeSheetRow(SHOPEE)], SHOPEE_BANNER, SHOPEE_HIDDEN_COLUMNS);
    expect([COL.categoria, COL.cenario, COL.frete].map((col) => sheet.getColumn(col).hidden)).toEqual([true, true, true]);
    expect(sheet.getColumn(COL.preco).hidden).toBe(false);
    expect((sheet.getRow(3).getCell(COL.recebe).value as { formula: string }).formula).toBe("$L3-$M3-$H3");
  });

  it("vendedor CPF com mais de 450 pedidos sai com R$3 a mais de taxa fixa", () => {
    expect(buildShopeeSheetRow({ ...SHOPEE, pricingRun: { sellerType: "cpf_over_450" } }))
      .toMatchObject({ commissionRate: 0.14, fixedFee: 23 });
  });
});

describe("frete e taxa fixa por faixa de preco", () => {
  // Caso real do Fellas (HATBRAND, Premium): a convergencia cotou os dois lados
  // do degrau de R$150 - abaixo o frete e 24.96, a partir dali 21.35.
  const FELLAS = {
    sku: "HATBRAND",
    productName: "Boné Trucker BJJ Brand",
    status: "ok",
    error: null,
    cost: 76,
    suggestedPrice: 150.46,
    marketplaceFeeAmount: 18.81,
    fixedFeeAmount: 0,
    shippingCostAmount: 21.35,
    taxPercent: 6,
    extraPercent: 0,
    extraFixedFee: 0,
    competitorAverage: null,
    competitorCount: 0,
    desiredMarginPercent: 15,
    competitivenessStatus: "ok",
    rawMarketplaceFee: JSON.stringify({
      request: { price: 150.46 },
      quote: { saleFeeAmount: 18.81 },
      path: [
        { price: 169, saleFeeAmount: 21.13, fixedFeeAmount: 0, shippingCostAmount: 21.35 },
        { price: 147.76, saleFeeAmount: 18.47, fixedFeeAmount: 0, shippingCostAmount: 24.96 },
        { price: 150.46, saleFeeAmount: 18.81, fixedFeeAmount: 0, shippingCostAmount: 21.35 }
      ]
    })
  };

  it("dois lados do degrau viram duas faixas, com o preco cotado mandando na sua", () => {
    const row = buildMlSheetRow(FELLAS);
    expect(row.segments).toHaveLength(2);
    expect(row.segments[0]).toMatchObject({ threshold: 0, shipping: 24.96 });
    // A faixa que contem o preco cotado recebe os valores da propria linha, pra
    // planilha continuar batendo com a tela centavo a centavo nesse preco.
    expect(row.segments[1]).toMatchObject({ threshold: 150.46, shipping: 21.35, fixedFee: 0 });
  });

  it("frete vira cadeia de IF e a comissao, que nao varia, continua numero", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(FELLAS)]);
    const linha = sheet.getRow(3);
    expect(linha.getCell(COL.frete).value).toEqual({ formula: "IF($L3>=150.46,21.35,24.96)", result: 21.35 });
    expect(linha.getCell(COL.taxaFixa).value).toBe(0);
    expect(typeof linha.getCell(COL.comissao).value).toBe("number");
  });

  it("preco-alvo devolve o mesmo R$150,46 que o motor convergiu, e nao os R$146,39 ingenuos", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(FELLAS)]);
    const alvo = sheet.getRow(3).getCell(COL.alvo).value as { formula: string; result: number };
    // Ingenuo (so a faixa de cima): (76+21.35)/0.665 = 146.39 - impossivel, o
    // frete abaixo de 150 nao e 21.35. A faixa de baixo pede 151.82, que tambem
    // nao cabe nela. Sobra o inicio da faixa de cima.
    expect(alvo.result).toBe(150.46);
    expect(alvo.formula).toContain("MIN(");
  });

  it("produto que nao cruzou degrau sai sem faixa e com a formula direta de antes", () => {
    const row = buildMlSheetRow({
      ...FELLAS,
      rawMarketplaceFee: JSON.stringify({
        path: [
          { price: 169, saleFeeAmount: 21.13, fixedFeeAmount: 0, shippingCostAmount: 21.35 },
          { price: 150.46, saleFeeAmount: 18.81, fixedFeeAmount: 0, shippingCostAmount: 21.35 }
        ]
      })
    });
    expect(row.segments).toEqual([]);
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [row]);
    expect(sheet.getRow(3).getCell(COL.frete).value).toBe(21.35);
    expect((sheet.getRow(3).getCell(COL.alvo).value as { formula: string }).formula).not.toContain("MIN(");
  });
});

describe("degrau de COMISSAO (regressao HATBRAND Premium)", () => {
  // Caminho cotado de verdade na rodada de 2026-08-26 13:45. O frete e 21,35 nos
  // dois lados - quem tem degrau aqui e a COMISSAO: 12,5% a partir de ~R$153,10
  // e 16,5% abaixo disso. Foi o caso que provou que agrupar faixa so por frete
  // nao bastava.
  const HATBRAND = {
    ...ML,
    sku: "HATBRAND", productName: "Boné Trucker BJJ Brand",
    cost: 76, suggestedPrice: 153.1, marketplaceFeeAmount: 19.14, fixedFeeAmount: 0,
    shippingCostAmount: 21.35, taxPercent: 6, extraPercent: 0, extraFixedFee: 0,
    desiredMarginPercent: 15, competitorMin: null, competitorAverage: null, competitorMax: null,
    rawMarketplaceFee: JSON.stringify({ path: [
      { price: 169, saleFeeAmount: 21.12, fixedFeeAmount: 0, shippingCostAmount: 21.35 },
      { price: 153.96, saleFeeAmount: 19.24, fixedFeeAmount: 0, shippingCostAmount: 21.35 },
      { price: 148.92, saleFeeAmount: 24.57, fixedFeeAmount: 0, shippingCostAmount: 21.35 },
      { price: 153.2, saleFeeAmount: 19.15, fixedFeeAmount: 0, shippingCostAmount: 21.35 },
      { price: 148.65, saleFeeAmount: 24.53, fixedFeeAmount: 0, shippingCostAmount: 21.35 },
      { price: 153.1, saleFeeAmount: 19.14, fixedFeeAmount: 0, shippingCostAmount: 21.35 }
    ]})
  };

  it("comissao diferente com o mesmo frete tambem vira faixa", () => {
    const row = buildMlSheetRow(HATBRAND);
    expect(row.segments).toHaveLength(2);
    expect(row.segments[0].commissionRate).toBeCloseTo(0.165, 3);
    expect(row.segments[1]).toMatchObject({ threshold: 153.1 });
    expect(row.segments[1].commissionRate).toBeCloseTo(0.125, 3);
  });

  it("preco-alvo para de prometer R$146,39, que e um preco com outra comissao", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(HATBRAND)]);
    const alvo = sheet.getRow(3).getCell(COL.alvo).value as { result: number };
    // 146,39 = (76+21,35)/(1-0,125-0,06-0,15), so que a 146,39 a comissao e
    // 16,5% e nao 12,5%. Com 16,5% o alvo seria 155,76, que ja esta na faixa de
    // cima - nenhuma das duas fecha 15% na propria faixa, entao a resposta e o
    // inicio da faixa de cima: exatamente o que o motor convergiu.
    expect(alvo.result).toBe(153.1);
  });

  it("a comissao na planilha acompanha a faixa de preco", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(HATBRAND)]);
    const comissao = sheet.getRow(3).getCell(COL.comissao).value as { formula: string; result: number };
    expect(comissao.formula).toContain("IF($L3>=153.1");
    expect(comissao.result).toBeCloseTo(0.125, 3);
  });

  it("ignora faixa com denominador invalido ao calcular o preco-alvo", () => {
    const row = buildMlSheetRow({ ...HATBRAND, desiredMarginPercent: 78 });
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [row]);
    const alvo = sheet.getRow(3).getCell(COL.alvo).value as { formula: string; result: number };

    // Na faixa inferior: 1 - 16,5% - 6% - 78% < 0. A faixa superior ainda
    // possui denominador positivo e precisa ser considerada em vez de MIN(0,...).
    expect(alvo.result).toBeGreaterThan(0);
    expect(alvo.formula).toMatch(/AND\(\$Q3>0,1-0\.165\d+-\$I3-\$J3-\$Q3>0\)/);
  });
});

describe("categoria confirmada x adivinhada", () => {
  const comCategoria = (over: Record<string, unknown>) => buildMlSheetRow({ ...ML, ...over } as never);

  it("categoria so sugerida sai em vermelho, com as outras opcoes na nota", () => {
    const row = comCategoria({
      categoryName: "Bonés",
      categoryStatus: "suggested",
      categorySuggestions: JSON.stringify([
        { categoryId: "MLB48241", categoryName: "Bonés" },
        { categoryId: "MLB269718", categoryName: "Águas Minerais" }
      ])
    });
    expect(row.categoryConfirmed).toBe(false);
    expect(row.categoryNote).toContain("adivinhou pelo nome");
    expect(row.categoryNote).toContain("Águas Minerais (MLB269718)");

    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [row]);
    const celula = sheet.getRow(3).getCell(COL.categoria);
    expect(celula.value).toBe("Bonés");
    expect((celula.fill as { fgColor?: { argb?: string } }).fgColor?.argb).toBe("FFF8D7DA");
    expect(celula.note).toContain("ATENÇÃO");
  });

  it("categoria confirmada nao ganha destaque de alerta", () => {
    const row = comCategoria({ categoryName: "Bermudas e Shorts", categoryStatus: "confirmed_manual" });
    expect(row.categoryConfirmed).toBe(true);
    const celula = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [row]).getRow(3).getCell(COL.categoria);
    expect((celula.fill as { fgColor?: { argb?: string } }).fgColor?.argb).not.toBe("FFF8D7DA");
    expect(celula.note).toContain("vale");
  });

  it("categoria vinda do anuncio confirmado tambem conta como confirmada", () => {
    expect(comCategoria({ categoryName: "X", categoryStatus: "confirmed_listing" }).categoryConfirmed).toBe(true);
    expect(comCategoria({ categoryName: "X", categoryStatus: "confirmed_catalog" }).categoryConfirmed).toBe(true);
  });

  it("Shopee e TikTok nao tem categoria e a coluna fica vazia", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Shopee", [buildShopeeSheetRow({
      sku: "S1", productName: "P", cost: 50, suggestedPrice: 100, marketplaceFeeAmount: 20,
      fixedFeeAmount: 4, shippingCostAmount: 0, taxPercent: 0, extraPercent: 0,
      extraFixedFee: 0, rawMarketplaceFee: null
    })]);
    const celula = sheet.getRow(3).getCell(COL.categoria);
    expect(celula.value).toBeNull();
    expect(celula.note).toBeUndefined();
  });
});

describe("latestResultPerProduct", () => {
  const em = (iso: string) => new Date(iso);
  const resultado = (sku: string, suggestedPrice: number | null, iso: string, productReviewId: string | null = null) =>
    ({ productReviewId, sku, productName: sku, suggestedPrice, createdAt: em(iso) });

  it("reprecificar um produto nao faz os outros sumirem da planilha", () => {
    const rows = latestResultPerProduct([
      resultado("A", 100, "2026-08-26T09:00:00Z", "p1"),
      resultado("B", 200, "2026-08-26T09:00:00Z", "p2"),
      resultado("A", 150, "2026-08-26T11:00:00Z", "p1") // rodada nova, so com o produto A
    ]);
    expect(rows.map((row) => [row.sku, row.suggestedPrice])).toEqual([["A", 150], ["B", 200]]);
  });

  it("rodada nova que falhou nao apaga o preco que o produto ja tinha", () => {
    const rows = latestResultPerProduct([
      resultado("A", 100, "2026-08-26T09:00:00Z", "p1"),
      resultado("A", null, "2026-08-26T11:00:00Z", "p1")
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].suggestedPrice).toBe(100);
  });

  it("produto que nunca fechou preco aparece assim mesmo", () => {
    expect(latestResultPerProduct([resultado("SEM", null, "2026-08-26T09:00:00Z")]).map((r) => r.sku))
      .toEqual(["SEM"]);
  });

  it("sem productReviewId, o SKU identifica o produto", () => {
    const rows = latestResultPerProduct([
      resultado("A", 10, "2026-08-26T09:00:00Z"),
      resultado("A", 20, "2026-08-26T11:00:00Z")
    ]);
    expect(rows).toEqual([expect.objectContaining({ sku: "A", suggestedPrice: 20 })]);
  });
});

describe("seletor de cenario (Classico/Premium x frete gratis/pago)", () => {
  // Numeros reais do Fellas (HAT, rodada de 2026-08-26 13:45): o ML obrigou
  // frete gratis, entao os dois cenarios "comprador paga" nem foram salvos.
  const cenario = (listingTypeId: string, buyerShippingStatus: string, price: number, fee: number, frete: number) => ({
    listingTypeId, buyerShippingStatus, suggestedPrice: price,
    marketplaceFeeAmount: fee, fixedFeeAmount: 0, shippingCostAmount: frete, quoteMetadata: null
  });
  const HAT = {
    ...ML,
    sku: "HAT", productName: "Boné Fellas Dad Hat",
    cost: 76, suggestedPrice: 153.1, marketplaceFeeAmount: 19.14, fixedFeeAmount: 0,
    shippingCostAmount: 21.35, taxPercent: 6, extraPercent: 0, extraFixedFee: 0,
    desiredMarginPercent: 15, listingTypeId: "gold_pro", buyerFreeShipping: true,
    rawMarketplaceFee: null,
    scenarios: [
      cenario("gold_special", "free", 140.82, 16.19, 19.05),
      cenario("gold_pro", "free", 153.1, 19.14, 21.35),
      // recusado pelo ML naquele preco: sem preco fechado, nao vira opcao
      cenario("gold_pro", "paid_by_buyer", null as never, null as never, null as never)
    ]
  };

  it("so os cenarios que o ML aceitou viram opcao, e a lista abre no escolhido", () => {
    const row = buildMlSheetRow(HAT);
    expect(row.scenarios.map((s) => s.label)).toEqual([
      "Clássico · frete grátis",
      "Premium · frete grátis"
    ]);
    expect(row.selectedScenario).toBe("Premium · frete grátis");
  });

  it("explica na celula por que \"comprador paga frete\" nao esta na lista", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow({
      ...HAT,
      scenarios: [
        { ...cenario("gold_special", "free", 140.82, 16.19, 19.05), mandatoryFreeShipping: true },
        { ...cenario("gold_pro", "free", 153.1, 19.14, 21.35), mandatoryFreeShipping: true }
      ]
    })]);
    expect(sheet.getRow(3).getCell(COL.cenario).note).toContain("exige frete grátis");
  });

  it("com cenario de comprador pagando, nao inventa explicacao nenhuma", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow({
      ...HAT,
      scenarios: [
        cenario("gold_pro", "free", 153.1, 19.14, 21.35),
        cenario("gold_pro", "paid_by_buyer", 131.75, 16.47, 0)
      ]
    })]);
    expect(sheet.getRow(3).getCell(COL.cenario).note).toBeUndefined();
  });

  it("a celula de cenario vira lista suspensa com as opcoes daquele produto", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(HAT)]);
    const celula = sheet.getRow(3).getCell(COL.cenario);
    expect(celula.value).toBe("Premium · frete grátis");
    expect(celula.dataValidation).toEqual({
      type: "list",
      allowBlank: false,
      formulae: ['"Clássico · frete grátis,Premium · frete grátis"']
    });
  });

  it("comissao e frete trocam junto com o cenario", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(HAT)]);
    const frete = sheet.getRow(3).getCell(COL.frete).value as { formula: string; result: number };
    expect(frete.formula).toBe('IF($D3="Clássico · frete grátis",19.05,21.35)');
    expect(frete.result).toBe(21.35); // o do cenario escolhido
    const comissao = sheet.getRow(3).getCell(COL.comissao).value as { formula: string };
    expect(comissao.formula).toContain('IF($D3="Clássico · frete grátis"');
  });

  it("o preco-alvo do cenario bate com o preco que o motor convergiu pra ele", () => {
    const row = buildMlSheetRow(HAT);
    // Premium: o motor fechou 153,10 com margem acima de 15%; o alvo exato de
    // 15% e um pouco abaixo disso. Classico: o motor fechou 140,82 CRAVADO em
    // 15%, entao o alvo tem que reproduzir esse numero.
    const classico = row.scenarios[0];
    const denominador = 1 - classico.commissionRate - 0.06 - 0.15;
    expect(round2((76 + classico.shipping) / denominador)).toBeCloseTo(140.82, 1);
  });

  it("produto de um cenario so nao ganha lista suspensa nem IF de cenario", () => {
    const row = buildMlSheetRow({ ...HAT, scenarios: [cenario("gold_pro", "free", 153.1, 19.14, 21.35)] });
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [row]);
    expect(sheet.getRow(3).getCell(COL.cenario).dataValidation).toBeUndefined();
    expect(sheet.getRow(3).getCell(COL.frete).value).toBe(21.35);
  });

  it("Shopee e TikTok nao tem cenario, e a coluna fica vazia sem quebrar", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Shopee", [buildShopeeSheetRow({
      sku: "S1", productName: "Produto Shopee", cost: 50, suggestedPrice: 100,
      marketplaceFeeAmount: 20, fixedFeeAmount: 4, shippingCostAmount: 0,
      taxPercent: 0, extraPercent: 0, extraFixedFee: 0, rawMarketplaceFee: null
    })]);
    expect(sheet.getRow(3).getCell(COL.cenario).value).toBeNull();
    expect(sheet.getRow(3).getCell(COL.frete).value).toBe(0);
  });
});

describe("addPricingSheet", () => {
  it("marketplace sem PricingRun gera aba vazia, so com aviso + cabecalho", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "TikTok Shop", []);
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getRow(2).getCell(COL.preco).value).toBe("✏ Preço de venda");
  });

  it("colunas de formula ficam travadas de verdade, as editaveis nao", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    // sheetProtection existe no exceljs mas nao nos types dele.
    expect((sheet as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection?.sheet).toBe(true);
    const linha = sheet.getRow(3);
    expect(linha.getCell(COL.preco).protection).toEqual({ locked: false });
    expect(linha.getCell(COL.custo).protection).toEqual({ locked: false });
    expect(linha.getCell(COL.imposto).protection).toEqual({ locked: false });
    expect(linha.getCell(COL.margemDesejada).protection).toEqual({ locked: false });
    expect(linha.getCell(COL.cenario).protection).toEqual({ locked: false });
    expect(linha.getCell(COL.margem).protection).toEqual({ locked: true });
    expect(linha.getCell(COL.alvo).protection).toEqual({ locked: true });
  });

  it("as colunas calculadas sao formulas que apontam pro preco da propria linha", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    const line = sheet.getRow(3);
    expect(line.getCell(COL.taxas).value).toEqual({
      formula: "ROUND($L3*$F3,2)+$G3+ROUND($L3*$I3,2)+ROUND($L3*$J3,2)+$K3",
      result: 12 // no preco cotado, reproduz exatamente a taxa que a tela mostra
    });
    expect(line.getCell(COL.recebe).value).toEqual({ formula: "$L3-$M3-$H3", result: 80 });
    expect(line.getCell(COL.lucro).value).toEqual({ formula: "$N3-$E3", result: 30 });
    expect(line.getCell(COL.margem).value).toEqual({ formula: 'IF($L3>0,$O3/$L3,"")', result: 0.3 });
  });

  it("preco-alvo responde por quanto vender pra bater exatamente a margem desejada", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    // (custo 50 + taxa fixa 2 + extra fixo 0 + frete 8) / (1 - 10% - 0% - 0% - 20%)
    const alvo = sheet.getRow(3).getCell(COL.alvo).value as { formula: string; result: number };
    expect(alvo.result).toBe(85.71);

    // ...e no preco-alvo a margem sai nos 20% pedidos: taxas 8.57 + 2, frete 8,
    // sobra 67.14, menos custo 50 = 17.14 de lucro sobre 85.71.
    const taxas = round2(85.71 * 0.1) + 2;
    const lucro = round2(85.71 - taxas - 8 - 50);
    expect(lucro / 85.71).toBeCloseTo(0.2, 3);
  });

  it("concorrencia vai pra planilha como premissa de mercado", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    expect(sheet.getRow(3).getCell(COL.concMin).value).toBe(80);
    expect(sheet.getRow(3).getCell(COL.concMed).value).toBe(90);
    expect(sheet.getRow(3).getCell(COL.concMax).value).toBe(155);
  });

  it("formatacao condicional aponta para margem, preco e preco-alvo atuais", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    const refs = (sheet as unknown as { conditionalFormattings: Array<{ ref: string }> })
      .conditionalFormattings.map((entry) => entry.ref);

    expect(refs).toEqual(["P3:P3", "L3:L3", "R3:R3", "L3:L3"]);
  });
});
