import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("persiste configuracao, aprovacao e auditoria multicanal", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");

  expect(schema).toContain("model ProjectMarketplaceConfig");
  expect(schema).toContain("@@unique([projectId, marketplace])");
  expect(schema).toContain("model MarketplacePriceApproval");
  expect(schema).toContain(
    "@@unique([projectId, productReviewId, marketplace])"
  );
  expect(schema).toContain("approvedPriceCents Int");
  expect(schema).toContain("model BlingPricePushBatch");
  expect(schema).toContain("model BlingPricePushItem");
  expect(schema).toContain('marketplace String @default("mercado_livre")');
});

it("cria migration aditiva com marketplace padrao", () => {
  const migration = readFileSync(
    "prisma/migrations/20260727180000_multimarketplace_pricing_bling/migration.sql",
    "utf8"
  );

  expect(migration).toContain("DEFAULT 'mercado_livre'");
});
