import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow } from "@/lib/pricing-sheet";

describe("buildMlSheetRow", () => {
  it("monta a linha a partir dos campos brutos de PricingProductResult, igual ao card decidido da tela", () => {
    const row = buildMlSheetRow({
      sku: "SKU-1",
      productName: "Produto ML",
      status: "ok",
      error: null,
      cost: 50,
      suggestedPrice: 100,
      marketplaceFeeAmount: 12,
      shippingCostAmount: 8,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      competitorAverage: 90,
      competitorCount: 3,
      desiredMarginPercent: 20,
      competitivenessStatus: "ok"
    });
    expect(row).toEqual({
      sku: "SKU-1",
      name: "Produto ML",
      cost: 50,
      price: 100,
      receives: 80, // 100 - 12 - 8
      marginPercent: 30 // (80 - 50) / 100 * 100
    });
  });
});

describe("buildShopeeSheetRow", () => {
  it("converte reais para centavos, chama evaluateShopeePrice via persistedPresentation, e volta pra reais", () => {
    const row = buildShopeeSheetRow({
      sku: "SKU-2",
      productName: "Produto Shopee",
      cost: 50,
      suggestedPrice: 100,
      marketplaceFeeAmount: 20,
      fixedFeeAmount: 4,
      shippingCostAmount: 0,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      rawMarketplaceFee: null
    });
    expect(row.sku).toBe("SKU-2");
    expect(row.name).toBe("Produto Shopee");
    expect(row.cost).toBe(50);
    expect(row.price).toBe(100);
    expect(row.receives).toBeCloseTo(76, 2);
    expect(row.marginPercent).toBeCloseTo(26, 2);
  });

  it("sem preco sugerido, a linha vem sem recebe/margem", () => {
    const row = buildShopeeSheetRow({
      sku: null,
      productName: "Sem preco",
      cost: null,
      suggestedPrice: null,
      marketplaceFeeAmount: null,
      fixedFeeAmount: null,
      shippingCostAmount: null,
      taxPercent: null,
      extraPercent: null,
      extraFixedFee: null,
      rawMarketplaceFee: null
    });
    expect(row.receives).toBeNull();
    expect(row.marginPercent).toBeNull();
  });
});

describe("buildTikTokSheetRow", () => {
  it("mesma conversao reais<->centavos da tela TikTok", () => {
    const row = buildTikTokSheetRow({
      sku: "SKU-3",
      productName: "Produto TikTok",
      cost: 50,
      suggestedPrice: 100,
      marketplaceFeeAmount: 10,
      fixedFeeAmount: 0,
      shippingCostAmount: 0,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0,
      rawMarketplaceFee: null
    });
    expect(row.receives).toBeCloseTo(90, 2);
    expect(row.marginPercent).toBeCloseTo(40, 2);
  });
});

describe("addPricingSheet", () => {
  it("marketplace sem PricingRun gera aba vazia, so com cabecalho, nunca omitida nem gera erro", () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = addPricingSheet(workbook, "TikTok Shop", []);
    expect(sheet.rowCount).toBe(1);
    expect(sheet.getRow(1).values).toEqual([undefined, "SKU", "Nome", "Custo", "Preço de venda", "Recebe", "Margem"]);
  });

  it("com linhas, cabecalho + uma linha por resultado", () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = addPricingSheet(workbook, "Mercado Livre", [
      { sku: "A", name: "Produto A", cost: 10, price: 20, receives: 15, marginPercent: 25 }
    ]);
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getRow(2).values).toEqual([undefined, "A", "Produto A", 10, 20, 15, 25]);
  });
});
