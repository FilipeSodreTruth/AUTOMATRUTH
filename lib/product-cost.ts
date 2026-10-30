import { parseBrazilianNumber } from "@/lib/utils";

export const MISSING_PRODUCT_COST_ERROR = "Sem custo valido. Defina o custo no card do produto, na tela do produto ou no Bling.";

export function readProductCost(raw: Record<string, unknown>): number | null {
  return parseBrazilianNumber(
    (
      raw.Custo ??
      raw.custo ??
      raw["Custo (R$)"] ??
      raw["Custo do produto"] ??
      raw["Preço de Custo"] ??
      raw["Preco de Custo"]
    ) as never
  );
}
