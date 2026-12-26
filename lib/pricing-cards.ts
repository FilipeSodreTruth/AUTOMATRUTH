import type { PriceRequest } from "./client-price-requests";
import { parseBrazilianNumber } from "@/lib/utils";

export type CardPriceRequest = PriceRequest & { productId: string; focus?: boolean };

export type AguardandoCardProduct = {
  priceRequest?: CardPriceRequest;
  id: string;
  sku: string | null;
  name: string;
  cost: number | null;
  defaultPrice: number | null;
  thumbnail: string | null;
};

export type PricingCardItem<TDecided> =
  | { kind: "aguardando"; product: AguardandoCardProduct }
  | { kind: "decidido"; result: TDecided };

// Merge puro: pra cada produto elegivel do projeto, decide se ja tem uma
// decisao de preco (decidido) ou nao (aguardando). Quem resolve "qual e o
// resultado mais recente" e a query que monta decidedResults (distinct +
// orderBy desc) - aqui so faz o casamento 1:1 por productReviewId.
export function buildPricingCardItems<TDecided extends { productReviewId?: string | null }>(
  products: AguardandoCardProduct[],
  decidedResults: TDecided[]
): PricingCardItem<TDecided>[] {
  const decidedByProductId = new Map(
    decidedResults
      .filter((result) => result.productReviewId)
      .map((result) => [result.productReviewId as string, result])
  );
  return products.map((product) => {
    const decided = decidedByProductId.get(product.id);
    return decided
      ? { kind: "decidido" as const, result: decided }
      : { kind: "aguardando" as const, product };
  });
}

export type ManualPricesResolution =
  | { ok: true; payload: Record<string, number> }
  | { ok: false; error: string };

// Regra de seguranca do modo "Por valor desejado" (achado Important #2 da
// revisao final): so pode entrar no payload um valor que o operador
// consegue VER na tela daquele card especifico.
//
// O input "Valor desejado (líquido)" so existe no card AGUARDANDO - la o
// `defaultPrice` chega pre-preenchido e editavel, entao usa-lo como fallback
// quando o operador nao digitou nada e correto: e exatamente o numero que
// esta na tela. O card DECIDIDO nao tem esse campo. A versao antiga desta
// funcao iterava TODO `manualPricingProducts` (que inclui tambem os produtos
// ja decididos, ver buildPricingCardItems) e caia no `defaultPrice` deles -
// com rodadas parciais isso tende a ser o preco bruto da planilha, sem
// relacao com a decisao atual, e virava preco vigente de uma
// PricingProductResult nova sem o operador ter escolhido nada visivel.
//
// Agora a iteracao e so sobre os ids efetivamente selecionados pra geracao e
// produto decidido selecionado vira erro claro, nunca fallback silencioso.
export function resolveManualPricesPayload({
  selectedIds,
  products,
  decidedResults,
  manualPrices
}: {
  selectedIds: string[];
  products: AguardandoCardProduct[];
  decidedResults: Array<{ productReviewId?: string | null; productName: string }>;
  manualPrices: Record<string, string>;
}): ManualPricesResolution {
  const productById = new Map(products.map((product) => [product.id, product]));
  const decidedNameById = new Map(
    decidedResults
      .filter((result) => result.productReviewId)
      .map((result) => [result.productReviewId as string, result.productName])
  );

  const semCampoVisivel = selectedIds
    .filter((id) => decidedNameById.has(id) || !productById.has(id))
    .map((id) => decidedNameById.get(id) || productById.get(id)?.name || id);
  if (semCampoVisivel.length > 0) {
    return {
      ok: false,
      error: `Produto já decidido não tem o campo "Valor desejado (líquido)" no card: ${semCampoVisivel.join(", ")}. Desmarque esse produto ou use o modo "Por margem".`
    };
  }

  const payload: Record<string, number> = {};
  for (const id of selectedIds) {
    const product = productById.get(id);
    if (!product) continue;
    const raw = manualPrices[product.id];
    if (raw == null || raw.trim() === "") {
      // Fallback seguro: e o valor pre-preenchido e visivel no input do card.
      if (product.defaultPrice != null && Number.isFinite(product.defaultPrice) && product.defaultPrice > 0) {
        payload[product.id] = product.defaultPrice;
      }
      continue;
    }
    const parsed = parseBrazilianNumber(raw);
    if (parsed == null || parsed <= 0) {
      return { ok: false, error: `Valor desejado inválido para "${product.name}".` };
    }
    payload[product.id] = parsed;
  }
  if (Object.keys(payload).length === 0) {
    return { ok: false, error: "Nenhum valor desejado válido informado." };
  }
  return { ok: true, payload };
}

export function parseBrazilianCost(value: string): number | null {
  const compact = value.trim().replace(/[^\d,.-]/g, "");
  if (!compact) return null;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}
