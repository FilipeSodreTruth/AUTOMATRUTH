import { expect, it } from "vitest";
import { calculatePromotion } from "@/lib/marketplace-promotion";
import { evaluateShopeePrice } from "@/lib/shopee-pricing";
import { evaluateTikTokPrice } from "@/lib/tiktok-pricing";

const base = { priceCents: 9693, costCents: 4500, taxBps: 600, extraPercentBps: 0, extraFixedCents: 200 };
const shop = { ...base, market: "shopee" as const, sellerType: "cnpj" as const, sellerShippingCostCents: 0 };
const tik = { ...base, market: "tiktok" as const, priceCents: 7908, affiliateBps: 1000 };

it("usa frete da Shopee e cobrança por CPF quando a promoção muda de faixa", () => {
  const input = { ...shop, sellerType: "cpf_over_450" as const, sellerShippingCostCents: 200 };
  const quote = calculatePromotion(input, { kind: "price", cents: 7999 });
  const exact = evaluateShopeePrice({ ...input, priceCents: 7999 });
  expect(quote.netProfit).toBe(exact.profitCents / 100);
  expect(quote.netMarginPercent).toBe(exact.marginBps / 100);
});

it("mantém o cenário de afiliado separado da margem alvo do TikTok", () => {
  const quote = calculatePromotion(tik, { kind: "margin", bps: 1500 });
  expect(quote).toMatchObject({ suggestedPrice: 79.08, discountBps: 0, netMarginPercent: 15,
    netProfit: 11.86, affiliate: { profit: 3.95, margin: 4.99 } });
});

it.each([shop, tik])("o desconto máximo de $market atinge a meta inclusive em centavos e mudanças de faixa", input => {
  for (const priceCents of [9693, 11891, 50100]) {
    const quote = calculatePromotion({ ...input, priceCents }, { kind: "margin", bps: 1000 });
    const priceAt = (bps: number) => Math.round(priceCents * (10000 - bps) / 10000);
    const nextPrice = priceAt(quote.discountBps! + 1);
    const next = input.market === "shopee" ? evaluateShopeePrice({ ...input, priceCents: nextPrice }) :
      evaluateTikTokPrice({ ...input, priceCents: nextPrice });
    expect(quote.suggestedPrice).toBe(priceAt(quote.discountBps!) / 100);
    expect(quote.netMarginPercent).toBeGreaterThanOrEqual(10);
    expect(next.marginBps).toBeLessThan(1000);
  }
});

it("exige custo e não inventa desconto para uma margem inalcançável", () => {
  expect(() => calculatePromotion({ ...shop, costCents: 0 }, { kind: "price", cents: 9000 })).toThrow(/custo/);
  expect(() => calculatePromotion(tik, { kind: "margin", bps: 9999 })).toThrow(/margem/i);
  expect(calculatePromotion(shop, { kind: "margin", bps: 2500 }).suggestedPrice).toBeGreaterThan(96.93);
});
