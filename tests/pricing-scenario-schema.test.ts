import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("permite Classico/Premium para frete pago e gratis", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  expect(schema).toContain("sellerReputation       String");
  expect(schema).toContain("@@unique([pricingProductResultId, listingTypeId, buyerShippingStatus])");
  expect(schema).toContain("quoteSource");
  expect(schema).toContain("billableWeightG");
  expect(schema).toContain("quoteMetadata");
});
