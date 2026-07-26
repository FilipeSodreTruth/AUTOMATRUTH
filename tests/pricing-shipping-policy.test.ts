import { describe, expect, it } from "vitest";
import { FREE_SHIPPING_THRESHOLD, resolveBuyerFreeShipping } from "@/lib/pricing-shipping-policy";

describe("resolveBuyerFreeShipping", () => {
  it("obriga frete gratis quando o preco atinge R$ 79,90", () => {
    expect(FREE_SHIPPING_THRESHOLD).toBe(79.9);
    expect(resolveBuyerFreeShipping("automatic", 79.9)).toBe(true);
    expect(resolveBuyerFreeShipping("automatic", 79.89)).toBe(false);
  });

  it("permite oferecer frete gratis abaixo do limite", () => {
    expect(resolveBuyerFreeShipping("always", 30)).toBe(true);
  });
});
