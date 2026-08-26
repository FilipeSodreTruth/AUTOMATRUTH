import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow } from "@/lib/pricing-sheet";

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
      competitorMax: 155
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

describe("addPricingSheet", () => {
  it("marketplace sem PricingRun gera aba vazia, so com aviso + cabecalho", () => {
    const sheet = addPricingSheet(new ExcelJS.Workbook(), "TikTok Shop", []);
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getRow(2).getCell(10).value).toBe("Preço de venda");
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
