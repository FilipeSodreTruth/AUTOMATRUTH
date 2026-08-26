import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow, latestResultPerProduct
} from "@/lib/pricing-sheet";

const round2 = (value: number) => Number(value.toFixed(2));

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
      segments: []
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

  it("taxa variavel + taxa fixa viram comissao% sobre o preco", () => {
    expect(buildShopeeSheetRow(base)).toMatchObject({ commissionRate: 0.2, fixedFee: 4, taxRate: 0.05 });
    expect(buildTikTokSheetRow(base)).toMatchObject({ commissionRate: 0.2, fixedFee: 4 });
  });

  it("breakdown salvo em rawMarketplaceFee manda sobre os campos soltos", () => {
    const row = buildShopeeSheetRow({ ...base, rawMarketplaceFee: JSON.stringify({ totalFeeCents: 3000 }) });
    expect(row.commissionRate).toBe(0.26); // (30 - 4) / 100
  });

  it("sem preco sugerido, a linha vem sem comissao (e sem formula na planilha)", () => {
    const row = buildShopeeSheetRow({ ...base, suggestedPrice: null, cost: null });
    expect(row.commissionRate).toBeNull();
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
    expect(linha.getCell(6).value).toEqual({ formula: "IF($J3>=150.46,21.35,24.96)", result: 21.35 });
    expect(linha.getCell(5).value).toBe(0);
    expect(typeof linha.getCell(4).value).toBe("number");
  });

  it("preco-alvo devolve o mesmo R$150,46 que o motor convergiu, e nao os R$146,39 ingenuos", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(FELLAS)]);
    const alvo = sheet.getRow(3).getCell(16).value as { formula: string; result: number };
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
    expect(sheet.getRow(3).getCell(6).value).toBe(21.35);
    expect((sheet.getRow(3).getCell(16).value as { formula: string }).formula).not.toContain("MIN(");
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

describe("addPricingSheet", () => {
  it("marketplace sem PricingRun gera aba vazia, so com aviso + cabecalho", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "TikTok Shop", []);
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getRow(2).getCell(10).value).toBe("✏ Preço de venda");
  });

  it("colunas de formula ficam travadas de verdade, as editaveis nao", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    // sheetProtection existe no exceljs mas nao nos types dele.
    expect((sheet as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection?.sheet).toBe(true);
    const linha = sheet.getRow(3);
    expect(linha.getCell(10).protection).toEqual({ locked: false }); // preco de venda
    expect(linha.getCell(3).protection).toEqual({ locked: false });  // custo
    expect(linha.getCell(7).protection).toEqual({ locked: false });  // impostos
    expect(linha.getCell(15).protection).toEqual({ locked: false }); // margem desejada
    expect(linha.getCell(14).protection).toEqual({ locked: true });  // margem (formula)
    expect(linha.getCell(16).protection).toEqual({ locked: true });  // preco-alvo (formula)
  });

  it("as colunas calculadas sao formulas que apontam pro preco da propria linha", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    const line = sheet.getRow(3);
    expect(line.getCell(11).value).toEqual({
      formula: "ROUND($J3*$D3,2)+$E3+ROUND($J3*$G3,2)+ROUND($J3*$H3,2)+$I3",
      result: 12 // no preco cotado, reproduz exatamente a taxa que a tela mostra
    });
    expect(line.getCell(12).value).toEqual({ formula: "$J3-$K3-$F3", result: 80 });
    expect(line.getCell(13).value).toEqual({ formula: "$L3-$C3", result: 30 });
    expect(line.getCell(14).value).toEqual({ formula: 'IF($J3>0,$M3/$J3,"")', result: 0.3 });
  });

  it("preco-alvo responde por quanto vender pra bater exatamente a margem desejada", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    // (custo 50 + taxa fixa 2 + extra fixo 0 + frete 8) / (1 - 10% - 0% - 0% - 20%)
    const alvo = sheet.getRow(3).getCell(16).value as { formula: string; result: number };
    expect(alvo.result).toBe(85.71);

    // ...e no preco-alvo a margem sai nos 20% pedidos: taxas 8.57 + 2, frete 8,
    // sobra 67.14, menos custo 50 = 17.14 de lucro sobre 85.71.
    const taxas = round2(85.71 * 0.1) + 2;
    const lucro = round2(85.71 - taxas - 8 - 50);
    expect(lucro / 85.71).toBeCloseTo(0.2, 3);
  });

  it("concorrencia vai pra planilha como premissa de mercado", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "Mercado Livre", [buildMlSheetRow(ML)]);
    expect(sheet.getRow(3).getCell(17).value).toBe(80);
    expect(sheet.getRow(3).getCell(18).value).toBe(90);
    expect(sheet.getRow(3).getCell(19).value).toBe(155);
  });
});
