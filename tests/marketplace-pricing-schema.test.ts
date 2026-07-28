import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const schema = readFileSync("prisma/schema.prisma", "utf8");
const migration = readFileSync(
  "prisma/migrations/20260727180000_multimarketplace_pricing_bling/migration.sql",
  "utf8"
);

function prismaBlock(kind: "model" | "enum", name: string): string {
  const match = schema.match(new RegExp(`${kind} ${name} \\{([\\s\\S]*?)\\n\\}`));
  expect(match, `${kind} ${name} deve existir`).not.toBeNull();
  return match![1];
}

function expectForeignKeyDeleteAction(
  sql: string,
  constraint: string,
  action: "CASCADE" | "SET NULL" | "RESTRICT"
): void {
  const statements = sql
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) =>
      statement.includes(`ADD CONSTRAINT "${constraint}"`)
    );

  expect(
    statements,
    `constraint ${constraint} deve ter um unico statement`
  ).toHaveLength(1);
  expect(statements[0]).toContain(`ON DELETE ${action}`);
}

it("rejeita acao de delecao errada mesmo quando a constraint seguinte usa a acao esperada", () => {
  const misleadingSql = `
ALTER TABLE "First"
ADD CONSTRAINT "First_parentId_fkey"
FOREIGN KEY ("parentId") REFERENCES "Parent"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Second"
ADD CONSTRAINT "Second_parentId_fkey"
FOREIGN KEY ("parentId") REFERENCES "Parent"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
`;

  expect(() =>
    expectForeignKeyDeleteAction(
      misleadingSql,
      "First_parentId_fkey",
      "CASCADE"
    )
  ).toThrow();
});

it("persiste o contexto multicanal da rodada e a configuracao por projeto", () => {
  const config = prismaBlock("model", "ProjectMarketplaceConfig");

  expect(schema).toMatch(
    /marketplace\s+String\s+@default\("mercado_livre"\)/
  );
  expect(schema).toMatch(/policyVersion\s+String\?/);
  expect(schema).toMatch(/sellerType\s+String\?/);
  expect(config).toMatch(/blingStoreId\s+String\?/);
  expect(config).toMatch(/blingStoreName\s+String\?/);
  expect(config).toMatch(/sellerType\s+String\?\s+@default\("cnpj"\)/);
  expect(config).toMatch(
    /project\s+Project\s+@relation\(fields: \[projectId\], references: \[id\], onDelete: Cascade\)/
  );
  expect(config).toContain("@@unique([projectId, marketplace])");
  expect(config).toContain("@@index([projectId])");
});

it("persiste o estado de confianca da categoria no resultado de precificacao", () => {
  const result = prismaBlock("model", "PricingProductResult");

  expect(result).toMatch(
    /categoryStatus\s+String\s+@default\("suggested"\)/
  );
  expect(result).toMatch(/categorySuggestions\s+String\?/);
  expect(result).toMatch(/categoryConfirmedAt\s+DateTime\?/);
  expect(result).toMatch(/categoryRevision\s+Int\s+@default\(0\)/);
});

it("persiste aprovacao por pai com autoria e referencias historicas", () => {
  const approval = prismaBlock("model", "MarketplacePriceApproval");

  for (const field of [
    "approvedPriceCents",
    "inputHash",
    "policyVersion",
    "calculationSnapshot",
    "approvedAt",
    "invalidatedAt",
  ]) {
    expect(approval).toContain(field);
  }
  expect(approval).toMatch(/approvedPriceCents\s+Int/);
  expect(approval).toMatch(
    /project\s+Project\s+@relation\(fields: \[projectId\], references: \[id\], onDelete: Cascade\)/
  );
  expect(approval).toMatch(
    /productReview\s+ProductReview\s+@relation\("MarketplacePriceApprovalProduct", fields: \[productReviewId\], references: \[id\], onDelete: Cascade\)/
  );
  expect(approval).toMatch(
    /pricingProductResult\s+PricingProductResult\?\s+@relation\(fields: \[pricingProductResultId\], references: \[id\], onDelete: SetNull\)/
  );
  expect(approval).toMatch(
    /pricingListingScenario\s+PricingListingScenario\?\s+@relation\(fields: \[pricingListingScenarioId\], references: \[id\], onDelete: SetNull\)/
  );
  expect(approval).toMatch(
    /approvedBy\s+User\s+@relation\("MarketplacePriceApprovalApprover", fields: \[approvedById\], references: \[id\]\)/
  );
  expect(approval).toContain(
    "@@unique([projectId, productReviewId, marketplace])"
  );
  expect(approval).toContain("@@index([projectId, marketplace, status])");
});

it("restringe o lote aos seis estados operacionais", () => {
  const statusEnum = prismaBlock("enum", "BlingPricePushBatchStatus");
  const values = statusEnum
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const batch = prismaBlock("model", "BlingPricePushBatch");

  expect(values).toEqual([
    "preview",
    "processing",
    "partial",
    "success",
    "failed",
    "expired",
  ]);
  expect(batch).toMatch(
    /status\s+BlingPricePushBatchStatus\s+@default\(preview\)/
  );
  expect(migration).toContain(
    `CREATE TYPE "BlingPricePushBatchStatus" AS ENUM ('preview', 'processing', 'partial', 'success', 'failed', 'expired');`
  );
  expect(migration).toContain(
    `"status" "BlingPricePushBatchStatus" NOT NULL DEFAULT 'preview'`
  );
});

it("persiste totais, validade e horarios do lote", () => {
  const batch = prismaBlock("model", "BlingPricePushBatch");

  for (const field of [
    "totalItems",
    "readyItems",
    "successItems",
    "failedItems",
    "previewedAt",
    "attemptedAt",
    "confirmedAt",
    "expiresAt",
  ]) {
    expect(batch).toContain(field);
  }
  expect(batch).toMatch(
    /project\s+Project\s+@relation\(fields: \[projectId\], references: \[id\], onDelete: Cascade\)/
  );
  expect(batch).toMatch(
    /requestedBy\s+User\?\s+@relation\("BlingPricePushBatchRequestedBy", fields: \[requestedById\], references: \[id\], onDelete: SetNull\)/
  );
  expect(batch).toContain("@@index([projectId, marketplace, status])");
  expect(batch).toContain("@@index([requestedById])");
  expect(batch).toContain("@@index([expiresAt])");
});

it("audita valores em centavos, vinculos Bling, resultado HTTP e horarios", () => {
  const item = prismaBlock("model", "BlingPricePushItem");

  expect(item).toMatch(/oldPriceCents\s+Int\?/);
  expect(item).toMatch(/oldPromotionalPriceCents\s+Int\?/);
  expect(item).toMatch(/newPriceCents\s+Int/);
  expect(item).toMatch(
    /newPromotionalPriceCents\s+Int\s+@default\(0\)/
  );
  for (const field of [
    "blingProductId",
    "blingProductStoreId",
    "status",
    "httpStatus",
    "errorMessage",
    "previewedAt",
    "attemptedAt",
    "confirmedAt",
  ]) {
    expect(item).toContain(field);
  }
  expect(item).toMatch(
    /batch\s+BlingPricePushBatch\s+@relation\(fields: \[batchId\], references: \[id\], onDelete: Cascade\)/
  );
  expect(item).toMatch(
    /parentProductReview\s+ProductReview\?\s+@relation\("BlingPricePushItemParent", fields: \[parentProductReviewId\], references: \[id\], onDelete: SetNull\)/
  );
  expect(item).toMatch(
    /productReview\s+ProductReview\?\s+@relation\("BlingPricePushItemProduct", fields: \[productReviewId\], references: \[id\], onDelete: SetNull\)/
  );
  expect(item).toContain("@@index([batchId, status])");
  expect(item).toContain("@@index([parentProductReviewId])");
  expect(item).toContain("@@index([productReviewId])");
});

it("mantem a migration aditiva com tabelas, indices e acoes de FK corretas", () => {
  expect(migration).toContain("DEFAULT 'mercado_livre'");
  for (const table of [
    "ProjectMarketplaceConfig",
    "MarketplacePriceApproval",
    "BlingPricePushBatch",
    "BlingPricePushItem",
  ]) {
    expect(migration).toContain(`CREATE TABLE "${table}"`);
  }
  for (const index of [
    "ProjectMarketplaceConfig_projectId_marketplace_key",
    "ProjectMarketplaceConfig_projectId_idx",
    "MarketplacePriceApproval_projectId_productReviewId_marketplace_key",
    "MarketplacePriceApproval_projectId_marketplace_status_idx",
    "MarketplacePriceApproval_pricingProductResultId_idx",
    "MarketplacePriceApproval_pricingListingScenarioId_idx",
    "MarketplacePriceApproval_approvedById_idx",
    "BlingPricePushBatch_projectId_marketplace_status_idx",
    "BlingPricePushBatch_requestedById_idx",
    "BlingPricePushBatch_expiresAt_idx",
    "BlingPricePushItem_batchId_status_idx",
    "BlingPricePushItem_parentProductReviewId_idx",
    "BlingPricePushItem_productReviewId_idx",
  ]) {
    expect(migration).toContain(`"${index}"`);
  }

  for (const constraint of [
    "ProjectMarketplaceConfig_projectId_fkey",
    "MarketplacePriceApproval_projectId_fkey",
    "MarketplacePriceApproval_productReviewId_fkey",
    "BlingPricePushBatch_projectId_fkey",
    "BlingPricePushItem_batchId_fkey",
  ]) {
    expectForeignKeyDeleteAction(migration, constraint, "CASCADE");
  }
  for (const constraint of [
    "MarketplacePriceApproval_pricingProductResultId_fkey",
    "MarketplacePriceApproval_pricingListingScenarioId_fkey",
    "BlingPricePushBatch_requestedById_fkey",
    "BlingPricePushItem_parentProductReviewId_fkey",
    "BlingPricePushItem_productReviewId_fkey",
  ]) {
    expectForeignKeyDeleteAction(migration, constraint, "SET NULL");
  }
  expectForeignKeyDeleteAction(
    migration,
    "MarketplacePriceApproval_approvedById_fkey",
    "RESTRICT"
  );

  for (const column of [
    `"blingProductId" TEXT`,
    `"blingProductStoreId" TEXT`,
    `"oldPriceCents" INTEGER`,
    `"oldPromotionalPriceCents" INTEGER`,
    `"newPriceCents" INTEGER NOT NULL`,
    `"newPromotionalPriceCents" INTEGER NOT NULL DEFAULT 0`,
    `"httpStatus" INTEGER`,
    `"errorMessage" TEXT`,
    `"previewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`,
    `"attemptedAt" TIMESTAMP(3)`,
    `"confirmedAt" TIMESTAMP(3)`,
    `"expiresAt" TIMESTAMP(3) NOT NULL`,
  ]) {
    expect(migration).toContain(column);
  }

  expect(migration).not.toMatch(/\bDROP\b/i);
  expect(migration).not.toMatch(/\bRENAME\b/i);
  expect(migration).not.toMatch(/\bALTER\s+COLUMN\b/i);
});
