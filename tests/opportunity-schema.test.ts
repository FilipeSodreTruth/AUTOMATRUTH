import { readFileSync } from "node:fs";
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
});
