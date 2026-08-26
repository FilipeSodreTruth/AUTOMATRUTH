import type ExcelJS from "exceljs";
import type { PricingDecisionInput } from "@/lib/pricing-decision-view";
import type { ShopeePricingTableResult } from "@/components/ShopeePricingTable";
import type { TikTokPricingTableResult } from "@/components/TikTokPricingTable";

// A planilha e viva: o cliente troca o "Preco de venda" e taxas/recebe/lucro/margem
// recalculam sozinhos no Excel/Google Sheets. Pra isso a comissao precisa virar
// PERCENTUAL (reage ao preco), nao o valor congelado da cotacao - por isso ela e
// DERIVADA do proprio valor persistido:
//   comissao% = (taxa total do marketplace - taxa fixa) / preco
// Assim, no preco original, a soma das taxas da exatamente o mesmo numero que a
// tela mostra (nunca recalcula por conta propria); fora dele, o cliente ve o efeito.
// Frete e taxa fixa ficam como estao na cotacao - o ML muda faixa de frete/taxa
// conforme o preco, entao mudanca grande exige refazer a cotacao na tela.
export type PricingSheetRow = {
  sku: string;
  name: string;
  cost: number | null;
  price: number | null;
  commissionRate: number | null;
  fixedFee: number;
  shipping: number;
  taxRate: number;
  extraRate: number;
  extraFixedFee: number;
  desiredMarginRate: number | null;
  competitorMin: number | null;
  competitorAverage: number | null;
  competitorMax: number | null;
};

type SheetSource = {
  sku: string | null;
  productName: string;
  cost: number | null;
  suggestedPrice: number | null;
  marketplaceFeeTotal: number;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent?: number | null;
  extraPercent?: number | null;
  extraFixedFee?: number | null;
  desiredMarginPercent?: number | null;
  competitorMin?: number | null;
  competitorAverage?: number | null;
  competitorMax?: number | null;
};

function toRow(source: SheetSource): PricingSheetRow {
  const price = source.suggestedPrice;
  const fixedFee = source.fixedFeeAmount || 0;
  return {
    sku: source.sku ?? "",
    name: source.productName,
    cost: source.cost,
    price,
    commissionRate: price && price > 0 ? (source.marketplaceFeeTotal - fixedFee) / price : null,
    fixedFee,
    shipping: source.shippingCostAmount || 0,
    taxRate: (source.taxPercent || 0) / 100,
    extraRate: (source.extraPercent || 0) / 100,
    extraFixedFee: source.extraFixedFee || 0,
    desiredMarginRate: source.desiredMarginPercent != null ? source.desiredMarginPercent / 100 : null,
    competitorMin: source.competitorMin ?? null,
    competitorAverage: source.competitorAverage ?? null,
    competitorMax: source.competitorMax ?? null
  };
}

type MlSheetInput = PricingDecisionInput & {
  sku: string | null;
  productName: string;
  fixedFeeAmount: number | null;
  competitorMin?: number | null;
  competitorMax?: number | null;
};

// No ML o sale_fee_amount ja inclui a taxa fixa (sale_fee_details.fixed_fee) -
// e so ele que a tela subtrai (toPricingDecision).
export function buildMlSheetRow(result: MlSheetInput): PricingSheetRow {
  return toRow({ ...result, marketplaceFeeTotal: result.marketplaceFeeAmount || 0 });
}

type MarketplaceSheetInput = {
  sku: string | null;
  productName: string;
  cost: number | null;
  suggestedPrice: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent: number | null;
  extraPercent: number | null;
  extraFixedFee: number | null;
  rawMarketplaceFee: string | null;
  desiredMarginPercent?: number | null;
  competitorMin?: number | null;
  competitorAverage?: number | null;
  competitorMax?: number | null;
};

// Shopee e TikTok compoem a taxa igual (persistedPresentation dos dois): o
// breakdown salvo em rawMarketplaceFee manda, senao taxa variavel + taxa fixa.
function buildMarketplaceSheetRow(result: MarketplaceSheetInput): PricingSheetRow {
  const breakdownCents = feeBreakdownCents(result.rawMarketplaceFee);
  return toRow({
    ...result,
    marketplaceFeeTotal: breakdownCents != null
      ? breakdownCents / 100
      : (result.marketplaceFeeAmount || 0) + (result.fixedFeeAmount || 0)
  });
}

function feeBreakdownCents(value: string | null) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const total = parsed.totalFeeCents;
    return Number.isSafeInteger(total) && (total as number) >= 0 ? (total as number) : null;
  } catch {
    return null;
  }
}

type ShopeeSheetInput = Omit<ShopeePricingTableResult, "productReview" | "id" | "productReviewId" | "pricingRun">
  & { desiredMarginPercent?: number | null };
type TikTokSheetInput = Omit<TikTokPricingTableResult, "productReview" | "id" | "productReviewId">
  & { desiredMarginPercent?: number | null };

export const buildShopeeSheetRow: (result: ShopeeSheetInput) => PricingSheetRow = buildMarketplaceSheetRow;
export const buildTikTokSheetRow: (result: TikTokSheetInput) => PricingSheetRow = buildMarketplaceSheetRow;

const MONEY = 'R$ #,##0.00';
const PERCENT = "0.00%";

type Role = "id" | "premissa" | "edit" | "calc" | "mercado";

const COLUMNS: { header: string; key: string; width: number; numFmt?: string; role: Role }[] = [
  { header: "SKU", key: "sku", width: 16, role: "id" },
  { header: "Nome", key: "name", width: 38, role: "id" },
  { header: "Custo", key: "cost", width: 12, numFmt: MONEY, role: "premissa" },
  { header: "Comissão", key: "commissionRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Taxa fixa", key: "fixedFee", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Frete", key: "shipping", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Impostos", key: "taxRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Extras %", key: "extraRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Extra fixo", key: "extraFixedFee", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Preço de venda", key: "price", width: 16, numFmt: MONEY, role: "edit" },
  { header: "Total de taxas", key: "fees", width: 14, numFmt: MONEY, role: "calc" },
  { header: "Recebe", key: "receives", width: 13, numFmt: MONEY, role: "calc" },
  { header: "Lucro", key: "profit", width: 13, numFmt: MONEY, role: "calc" },
  { header: "Margem", key: "marginPercent", width: 11, numFmt: PERCENT, role: "calc" },
  { header: "Margem desejada", key: "desiredMarginRate", width: 16, numFmt: PERCENT, role: "premissa" },
  { header: "Preço p/ margem desejada", key: "targetPrice", width: 20, numFmt: MONEY, role: "calc" },
  { header: "Concorrente mín.", key: "competitorMin", width: 15, numFmt: MONEY, role: "mercado" },
  { header: "Concorrente médio", key: "competitorAverage", width: 16, numFmt: MONEY, role: "mercado" },
  { header: "Concorrente máx.", key: "competitorMax", width: 15, numFmt: MONEY, role: "mercado" }
];

const HEADER_FILL: Record<Role, string> = {
  id: "FFE9ECEF",
  premissa: "FFDCE9F7",
  edit: "FFFFE08A",
  calc: "FFDFE7E3",
  mercado: "FFE7E0EC"
};

const BODY_FILL: Partial<Record<Role, string>> = {
  premissa: "FFF4F8FC",
  edit: "FFFFF6D6",
  calc: "FFF6F8F7",
  mercado: "FFF7F4FA"
};

const BANNER = "Edite APENAS a coluna amarela (Preço de venda): total de taxas, recebe, lucro e margem recalculam sozinhos. "
  + "Margem — verde: igual ou acima da desejada · amarelo: abaixo da desejada · vermelho: prejuízo. "
  + "Colunas azuis são as premissas da cotação (comissão da categoria, taxa fixa, frete, impostos) — mude só se a sua condição for outra. "
  + "\"Preço p/ margem desejada\" diz por quanto vender para bater a margem — fica vermelho se esse preço passar do maior concorrente, e o preço fica âmbar quando você passa do mercado. "
  + "Atenção: frete e taxa fixa do Mercado Livre mudam de faixa conforme o preço; em mudança grande, refaça a cotação na tela.";

const HEADER_ROW = 2;
const FIRST_DATA_ROW = HEADER_ROW + 1;

function solid(argb: string) {
  return { type: "pattern", pattern: "solid", fgColor: { argb } } as const;
}

function round2(value: number) {
  return Number(value.toFixed(2));
}

// Aba sempre existe, mesmo sem nenhuma linha (marketplace sem PricingRun ainda) -
// so o banner + cabecalho, nunca omitida nem gera erro (ver spec).
export function addPricingSheet(workbook: ExcelJS.Workbook, name: string, rows: PricingSheetRow[]) {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = COLUMNS.map((column) => ({ key: column.key, width: column.width }));

  const banner = sheet.addRow([BANNER]);
  sheet.mergeCells(1, 1, 1, COLUMNS.length);
  banner.height = 46;
  banner.getCell(1).alignment = { vertical: "middle", wrapText: true };
  banner.getCell(1).font = { bold: true, size: 10, color: { argb: "FF1F3A5F" } };
  banner.getCell(1).fill = solid("FFEAF2FB");

  const header = sheet.addRow(COLUMNS.map((column) => column.header));
  header.height = 22;
  COLUMNS.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.font = { bold: true };
    cell.alignment = { vertical: "middle", wrapText: true };
    cell.fill = solid(HEADER_FILL[column.role]);
  });

  for (const row of rows) {
    const line = FIRST_DATA_ROW + sheet.rowCount - HEADER_ROW;
    const added = sheet.addRow({ ...row, ...formulas(row, line) });
    COLUMNS.forEach((column, index) => {
      const cell = added.getCell(index + 1);
      if (column.numFmt) cell.numFmt = column.numFmt;
      const fill = BODY_FILL[column.role];
      if (fill) cell.fill = solid(fill);
      if (column.role === "edit") cell.font = { bold: true };
    });
  }

  sheet.views = [{ state: "frozen", xSplit: 2, ySplit: HEADER_ROW }];
  sheet.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW, column: COLUMNS.length } };
  if (rows.length) addHighlights(sheet, FIRST_DATA_ROW + rows.length - 1);
  return sheet;
}

// Mesma conta da tela, so que em formula: taxas sobre o preco + fixas, frete por
// fora, lucro contra o custo. Custo vazio? A formula continua valendo - o cliente
// digita o custo na coluna C e a margem aparece.
function formulas(row: PricingSheetRow, line: number) {
  if (row.price == null || row.commissionRate == null) return {};
  const cost = row.cost ?? 0;
  const fees = round2(
    round2(row.price * row.commissionRate) + row.fixedFee
      + round2(row.price * row.taxRate) + round2(row.price * row.extraRate) + row.extraFixedFee
  );
  const receives = round2(row.price - fees - row.shipping);
  const profit = round2(receives - cost);
  return {
    fees: {
      formula: `ROUND($J${line}*$D${line},2)+$E${line}+ROUND($J${line}*$G${line},2)+ROUND($J${line}*$H${line},2)+$I${line}`,
      result: fees
    },
    receives: { formula: `$J${line}-$K${line}-$F${line}`, result: receives },
    profit: { formula: `$L${line}-$C${line}`, result: profit },
    marginPercent: {
      formula: `IF($J${line}>0,$M${line}/$J${line},"")`,
      result: row.price > 0 ? profit / row.price : 0
    },
    // Formula reversa: custo + fixos + frete, dividido por 1 menos todos os
    // percentuais. Responde "por quanto eu preciso vender", sem iterar. Fica em
    // branco quando nao ha margem desejada ou quando os percentuais somam 100%
    // ou mais (nenhum preco fecha essa conta).
    targetPrice: {
      formula:
        `IF(AND($O${line}>0,1-$D${line}-$G${line}-$H${line}-$O${line}>0),` +
        `($C${line}+$E${line}+$I${line}+$F${line})/(1-$D${line}-$G${line}-$H${line}-$O${line}),"")`,
      result: targetPrice(row) ?? ""
    }
  };
}

function targetPrice(row: PricingSheetRow) {
  if (row.commissionRate == null || !row.desiredMarginRate) return null;
  const denominator = 1 - row.commissionRate - row.taxRate - row.extraRate - row.desiredMarginRate;
  if (denominator <= 0) return null;
  return round2(((row.cost ?? 0) + row.fixedFee + row.extraFixedFee + row.shipping) / denominator);
}

// Semaforo da margem + destaque no preco quando o produto da prejuizo: o cliente
// bate o olho e sabe qual linha (e qual celula) ele precisa mexer.
function addHighlights(sheet: ExcelJS.Worksheet, lastRow: number) {
  const first = FIRST_DATA_ROW;
  sheet.addConditionalFormatting({
    ref: `N${first}:N${lastRow}`,
    rules: [
      {
        type: "expression", priority: 1, formulae: [`AND($J${first}>0,$M${first}<0)`],
        style: { fill: solid("FFF8D7DA"), font: { bold: true, color: { argb: "FF842029" } } }
      },
      {
        type: "expression", priority: 2, formulae: [`AND($J${first}>0,$O${first}>0,$N${first}<$O${first})`],
        style: { fill: solid("FFFFF3CD"), font: { bold: true, color: { argb: "FF8A6100" } } }
      },
      {
        type: "expression", priority: 3, formulae: [`AND($J${first}>0,$M${first}>=0)`],
        style: { fill: solid("FFD1E7DD"), font: { bold: true, color: { argb: "FF0F5132" } } }
      }
    ]
  });
  // Preco acima do maior concorrente: a margem pode ter melhorado, mas o anuncio
  // saiu do mercado - o outro lado da mesma decisao.
  sheet.addConditionalFormatting({
    ref: `J${first}:J${lastRow}`,
    rules: [
      {
        type: "expression", priority: 5, formulae: [`AND($S${first}>0,$J${first}>$S${first})`],
        style: { fill: solid("FFFFE8CC") }
      }
    ]
  });
  // Nem sempre a margem desejada cabe neste mercado: se o proprio preco-alvo ja
  // passa do maior concorrente, o problema nao e o preco, e a margem pedida.
  sheet.addConditionalFormatting({
    ref: `P${first}:P${lastRow}`,
    rules: [
      {
        type: "expression", priority: 6, formulae: [`AND($S${first}>0,$P${first}>$S${first})`],
        style: { font: { bold: true, color: { argb: "FF842029" } } }
      }
    ]
  });
  sheet.addConditionalFormatting({
    ref: `J${first}:J${lastRow}`,
    rules: [
      {
        type: "expression", priority: 4, formulae: [`AND($J${first}>0,$M${first}<0)`],
        style: {
          font: { bold: true, color: { argb: "FF842029" } },
          border: {
            top: { style: "medium", color: { argb: "FFDC3545" } },
            left: { style: "medium", color: { argb: "FFDC3545" } },
            bottom: { style: "medium", color: { argb: "FFDC3545" } },
            right: { style: "medium", color: { argb: "FFDC3545" } }
          }
        }
      }
    ]
  });
}
