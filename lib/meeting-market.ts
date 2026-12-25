import { amazonFees, type AmazonContext } from "./amazon-dba";
import { calculateShopeeFees, SHOPEE_POLICY_VERSION } from "./shopee-pricing";
import { evaluateTikTokPrice, TIKTOK_POLICY_VERSION } from "./tiktok-pricing";

export const markets = {
  mercado_livre: "Mercado Livre",
  shopee: "Shopee",
  tiktok: "TikTok Shop",
  amazon: "Amazon"
} as const;
export type Market = keyof typeof markets;
export type LocalMarket = Exclude<Market, "mercado_livre">;
export const policy = {
  shopee: SHOPEE_POLICY_VERSION,
  tiktok: TIKTOK_POLICY_VERSION,
  amazon: "amazon-dba-br-2026-12"
};
export const maxLocalCents = 100_000_000;

export function localFees(market: LocalMarket, priceCents: number, amazon?: AmazonContext) {
  if (market === "amazon") return amazonFees(priceCents, amazon);
  const tiktok = market === "tiktok" ? evaluateTikTokPrice({ priceCents, costCents: 0 }) : null;
  const fees = tiktok?.fees ?? calculateShopeeFees({ priceCents, sellerType: "cnpj" });
  return { ...fees, shippingCents: tiktok?.shippingServiceFeeCents ?? 0 };
}
