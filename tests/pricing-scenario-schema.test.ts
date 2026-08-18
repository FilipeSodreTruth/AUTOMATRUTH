import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("permite Classico/Premium para frete pago e gratis", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  expect(schema).toContain("sellerReputation       String");
  expect(schema).toContain(
    '@@unique([pricingProductResultId, listingTypeId, buyerShippingStatus], map: "PricingListingScenario_result_listing_shipping_key")'
  );
  expect(schema).toContain("quoteSource");
  expect(schema).toContain("billableWeightG");
  expect(schema).toContain("quoteMetadata");
});

it("impede cenarios novos sem status de frete", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  expect(schema).toMatch(/buyerShippingStatus\s+String\s+@default\("unknown"\)/);
});

it("normaliza status legado antes de exigir a chave completa", () => {
  // normaliza CRLF: no checkout Windows o git converte o .sql e o indexOf com \n falhava
  const migration = readFileSync(
    "prisma/migrations/20260726140000_official_ml_quotes/migration.sql",
    "utf8"
  ).replace(/\r\n/g, "\n");
  const backfillAt = migration.indexOf(
    `UPDATE "PricingListingScenario"
SET "buyerShippingStatus" = 'unknown'
WHERE "buyerShippingStatus" IS NULL;`
  );
  const requiredAt = migration.indexOf(
    `ALTER TABLE "PricingListingScenario"
ALTER COLUMN "buyerShippingStatus" SET DEFAULT 'unknown',
ALTER COLUMN "buyerShippingStatus" SET NOT NULL;`
  );
  const uniqueIndexAt = migration.indexOf(
    `CREATE UNIQUE INDEX "PricingListingScenario_result_listing_shipping_key"`
  );

  expect(backfillAt).toBeGreaterThanOrEqual(0);
  expect(requiredAt).toBeGreaterThan(backfillAt);
  expect(uniqueIndexAt).toBeGreaterThan(requiredAt);
});
