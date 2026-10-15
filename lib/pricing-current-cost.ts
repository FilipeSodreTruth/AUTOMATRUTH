import { fromJsonString } from "@/lib/json";
import { readProductCost } from "@/lib/product-cost";

type CurrentCostProduct = {
  cost?: number | null;
  rawSpreadsheetData?: string | null;
};

// O cadastro manda. Dados anteriores a coluna cost ainda usam Custo no JSON.
// Uma limpeza remove ambos; nesse caso nao ressuscita o custo da rodada antiga.
export function currentProductCost(
  product: CurrentCostProduct | null | undefined,
  fallbackCost: number | null
): number | null {
  if (!product) return fallbackCost;
  if (product.cost != null) return product.cost;
  const rawCost = readProductCost(fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {}));
  return rawCost ?? (product.cost === null ? null : fallbackCost);
}

export function withCurrentProductCost<T extends {
  cost: number | null;
  productReview?: CurrentCostProduct | null;
}>(result: T): T & { costChanged: boolean } {
  const cost = currentProductCost(result.productReview, result.cost);
  return { ...result, cost, costChanged: cost !== result.cost };
}

export function withCurrentScenarioCost<T extends {
  suggestedPrice: number | null;
  netReceivable: number | null;
  taxAmount: number | null;
  extraFeeAmount: number | null;
  netProfit: number | null;
  netMarginPercent: number | null;
}>(scenario: T, cost: number | null): T {
  if (cost == null || scenario.suggestedPrice == null || scenario.suggestedPrice <= 0
    || scenario.netReceivable == null || scenario.taxAmount == null || scenario.extraFeeAmount == null) {
    return { ...scenario, netProfit: null, netMarginPercent: null };
  }
  const profitCents = Math.round(scenario.netReceivable * 100) - Math.round(scenario.taxAmount * 100)
    - Math.round(scenario.extraFeeAmount * 100) - Math.round(cost * 100);
  const netProfit = profitCents / 100;
  return { ...scenario, netProfit, netMarginPercent: Number((netProfit * 100 / scenario.suggestedPrice).toFixed(2)) };
}
