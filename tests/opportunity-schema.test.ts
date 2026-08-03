import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const schema = readFileSync("prisma/schema.prisma", "utf8");

describe("opportunity study schema", () => {
  it("persiste amostra, evidencias, comparaveis e conclusao sem score", () => {
    expect(schema).toContain("model SourcingResearchQuery");
    expect(schema).toContain("model SourcingComparable");
    expect(schema).toContain("model SourcingEvidence");
    expect(schema).toContain("sampleSeed");
    expect(schema).toContain("sampleManifest");
    expect(schema).toContain("finalistProductReviewId");
    expect(schema).toContain("conclusionReasons");
  });

  it("adiciona lease e revisao de pre-requisitos sem alterar dados existentes", () => {
    expect(schema).toContain("researchLeaseGeneration Int");
    expect(schema).toContain("researchLeaseStartedAt  DateTime?");
    expect(schema).toContain("researchPrerequisiteHash String?");
    expect(schema).toContain("currentPhotoEvidenceHash String?");
    const migration = "prisma/migrations/20260801120000_opportunity_runner_lease/migration.sql";
    expect(existsSync(migration)).toBe(true);
    const sql = readFileSync(migration, "utf8");
    expect(sql).toContain('ADD COLUMN "researchLeaseGeneration" INTEGER NOT NULL DEFAULT 0');
    expect(sql).toContain('ADD COLUMN "currentPhotoEvidenceHash" TEXT');
    expect(sql).not.toMatch(/DROP|DELETE|TRUNCATE/i);
  });

  it("adiciona proveniencia muitos-para-muitos e faz backfill aditivo do queryId legado", () => {
    expect(schema).toContain("model SourcingComparableQuery");
    expect(schema).toContain("@@id([comparableId, queryId])");
    const migration = "prisma/migrations/20260802150000_opportunity_comparable_queries/migration.sql";
    expect(existsSync(migration)).toBe(true);
    const sql = readFileSync(migration, "utf8");
    expect(sql).toContain('CREATE TABLE "SourcingComparableQuery"');
    expect(sql).toContain('SELECT "id", "queryId", "capturedAt"');
    expect(sql).toContain('WHERE "queryId" IS NOT NULL');
    expect(sql).not.toMatch(/(^|\n)\s*(DROP|DELETE|TRUNCATE)\b/i);
  });

  it("vincula evidencia oficial a geracao de pre-requisitos com migracao aditiva", () => {
    expect(schema).toMatch(/prerequisiteHash\s+String\?/);
    expect(schema).toContain('@@index([itemId, queryId, source, prerequisiteHash, evidenceKey, staleAt], map: "SourcingEvidence_cache_prerequisite_idx")');
    const migration = "prisma/migrations/20260802180000_opportunity_evidence_prerequisite/migration.sql";
    expect(existsSync(migration)).toBe(true);
    const sql = readFileSync(migration, "utf8");
    expect(sql).toContain('ADD COLUMN "prerequisiteHash" TEXT');
    expect(sql).toContain('CREATE INDEX "SourcingEvidence_cache_prerequisite_idx"');
    expect(sql).not.toMatch(/(^|\n)\s*(DROP|DELETE|TRUNCATE)\b/i);
  });
});
