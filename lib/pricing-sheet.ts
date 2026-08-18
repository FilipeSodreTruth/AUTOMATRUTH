import type ExcelJS from "exceljs";
import { toPricingDecision, type PricingDecisionInput } from "@/lib/pricing-decision-view";
import { marginPercentValue } from "@/components/pricing/PricingWorkspace";
import { persistedPresentation as shopeePresentation, type ShopeePricingTableResult } from "@/components/ShopeePricingTable";
import { persistedPresentation as tiktokPresentation, type TikTokPricingTableResult } from "@/components/TikTokPricingTable";

export type PricingSheetRow = {
  sku: string;
  name: string;
  cost: number | null;
  price: number | null;
  receives: number | null;
  marginPercent: number | null;
};

type MlSheetInput = PricingDecisionInput & { sku: string | null; productName: string };

// Mesma logica exibida no card decidido de MlPricingPanel.tsx: toPricingDecision()
// + marginPercentValue(decision.profit, suggestedPrice) - nunca recalcula por conta propria.
export function buildMlSheetRow(result: MlSheetInput): PricingSheetRow {
  const decision = toPricingDecision(result);
  return {
    sku: result.sku ?? "",
    name: result.productName,
    cost: result.cost,
    price: result.suggestedPrice,
    receives: decision.netReceivable,
    marginPercent: marginPercentValue(decision.profit, result.suggestedPrice)
  };
}

type ShopeeSheetInput = Omit<ShopeePricingTableResult, "productReview" | "id" | "productReviewId" | "pricingRun">;

export function buildShopeeSheetRow(result: ShopeeSheetInput): PricingSheetRow {
  const presentation = shopeePresentation({ ...result, productReview: null } as ShopeePricingTableResult);
  return {
    sku: result.sku ?? "",
    name: result.productName,
    cost: result.cost,
    price: result.suggestedPrice,
    receives: presentation ? presentation.netReceivableCents / 100 : null,
    marginPercent: presentation?.marginBps != null ? presentation.marginBps / 100 : null
  };
}

type TikTokSheetInput = Omit<TikTokPricingTableResult, "productReview" | "id" | "productReviewId">;

export function buildTikTokSheetRow(result: TikTokSheetInput): PricingSheetRow {
  const presentation = tiktokPresentation({ ...result, productReview: null } as TikTokPricingTableResult);
  return {
    sku: result.sku ?? "",
    name: result.productName,
    cost: result.cost,
    price: result.suggestedPrice,
    receives: presentation ? presentation.netReceivableCents / 100 : null,
    marginPercent: presentation?.marginBps != null ? presentation.marginBps / 100 : null
  };
}

const PRICING_SHEET_COLUMNS: Partial<ExcelJS.Column>[] = [
  { header: "SKU", key: "sku", width: 18 },
  { header: "Nome", key: "name", width: 40 },
  { header: "Custo", key: "cost", width: 14, style: { numFmt: "0.00" } },
  { header: "Preço de venda", key: "price", width: 16, style: { numFmt: "0.00" } },
  { header: "Recebe", key: "receives", width: 14, style: { numFmt: "0.00" } },
  { header: "Margem", key: "marginPercent", width: 12, style: { numFmt: '0.00"%"' } }
];

// Aba sempre existe, mesmo sem nenhuma linha (marketplace sem PricingRun ainda) -
// so o cabecalho, nunca omitida nem gera erro (ver spec).
export function addPricingSheet(workbook: ExcelJS.Workbook, name: string, rows: PricingSheetRow[]) {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = PRICING_SHEET_COLUMNS;
  sheet.addRows(rows);
  return sheet;
}
