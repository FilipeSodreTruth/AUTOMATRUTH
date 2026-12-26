import { evaluateShopeePrice, findMinimumShopeePrice, type ShopeeSellerType } from "./shopee-pricing";
import { evaluateTikTokPrice, findMinimumTikTokPrice } from "./tiktok-pricing";

export type PromotionTarget = { kind: "price"; cents: number } | { kind: "margin"; bps: number };
export type PromotionQuote = {
  suggestedPrice: number | null;
  netMarginPercent: number | null;
  netProfit: number | null;
  discountBps?: number;
  affiliate?: { profit: number; margin: number };
  commissionBps?: number;
  fixedFeeCents?: number;
};

export type PromotionInput = {
  priceCents: number;
  costCents: number;
  taxBps: number;
  extraPercentBps: number;
  extraFixedCents: number;
} & (
  | { market: "shopee"; sellerType: ShopeeSellerType; sellerShippingCostCents: number }
  | { market: "tiktok"; affiliateBps: number }
);

export function calculatePromotion(input: PromotionInput, target: PromotionTarget): PromotionQuote {
  if (!Number.isSafeInteger(input.costCents) || input.costCents <= 0) throw new Error("Informe o custo do produto.");
  const evaluate = (priceCents: number) => input.market === "shopee"
    ? evaluateShopeePrice({ ...input, priceCents }) : evaluateTikTokPrice({ ...input, priceCents });

  let discountBps: number | undefined;
  let scenario;
  if (target.kind === "price") {
    scenario = evaluate(target.cents);
  } else {
    const desiredMarginBps = target.bps;
    try {
      scenario = input.market === "shopee"
        ? findMinimumShopeePrice({ ...input, desiredMarginBps })
        : findMinimumTikTokPrice({ ...input, desiredMarginBps });
    } catch {
      throw new Error("Não foi possível atingir essa margem. Confira os custos e a meta.");
    }
    if (scenario.priceCents <= input.priceCents) {
      // Começa no maior desconto de duas casas que ainda arredonda para o preço mínimo.
      // Um centavo a mais pode mudar a faixa de tarifa. Confira a margem do preço efetivo.
      const limit = Math.floor(((input.priceCents - scenario.priceCents) * 10000 + 5000) / input.priceCents);
      for (let bps = Math.min(limit, 9999); bps >= 0; bps--) {
        const priceCents = Math.round(input.priceCents * (10000 - bps) / 10000);
        const actual = evaluate(priceCents);
        if (actual.marginBps >= desiredMarginBps) {
          discountBps = priceCents === input.priceCents ? 0 : bps;
          scenario = actual;
          break;
        }
      }
      if (discountBps == null) throw new Error("Nenhum desconto de duas casas atinge essa margem. Ajuste o preço de tabela.");
    }
  }
  const { priceCents, profitCents, marginBps, fees } = scenario;
  const affiliateProfit = input.market === "tiktok" && input.affiliateBps > 0
    ? profitCents - Math.round(priceCents * input.affiliateBps / 10000) : null;
  return {
    suggestedPrice: priceCents / 100,
    netProfit: profitCents / 100,
    netMarginPercent: marginBps / 100,
    discountBps,
    commissionBps: fees.percentBps,
    fixedFeeCents: fees.fixedFeeCents,
    affiliate: affiliateProfit == null ? undefined : {
      profit: affiliateProfit / 100,
      margin: Math.round(affiliateProfit * 10000 / priceCents) / 100
    }
  };
}
