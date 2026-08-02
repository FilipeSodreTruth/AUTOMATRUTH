import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  completeOpportunityStudy,
  deriveOpportunityDecisionForCompletion
} from "@/lib/opportunities/complete-study";
import { buildOpportunityReport } from "@/lib/opportunities/report";

const now = new Date("2026-08-03T12:00:00.000Z");
const photoHash = "a".repeat(64);
const confirmationHash = "b".repeat(64);
const categoryProofHash = "d".repeat(64);
const queries = [
  { id: "q1", queryText: "legging feminina plus size", purpose: "tipo_publico", status: "completed" },
  { id: "q2", queryText: "legging academia plus size", purpose: "segmento_diferencial", status: "completed" },
  { id: "q3", queryText: "calça legging feminina", purpose: "tecido_linha", status: "completed" }
];

function prerequisiteHash(categoryConfirmationHash: string | null) {
  return createHash("sha256").update(JSON.stringify({
    photoEvidenceHash: photoHash,
    profileConfirmationHash: confirmationHash,
    categoryConfirmationHash,
    queries: queries.map(({ id, queryText, purpose }) => ({ id, queryText, purpose }))
  })).digest("hex");
}

function categoryEvidences(itemId: string) {
  const rawPayload = JSON.stringify({
    evidenceType: "category_confirmation",
    itemId,
    categoryId: "MLB123",
    officialValidationHash: categoryProofHash,
    reviewedByEmail: "admin@example.com",
    reviewedAt: "2026-08-02T11:00:00.000Z"
  });
  const contentHash = createHash("sha256").update(rawPayload).digest("hex");
  return {
    contentHash,
    rows: [
      {
        source: "human_correction",
        evidenceKey: `category-confirmation:${itemId}`,
        contentHash,
        rawPayload,
        staleAt: null
      },
      {
        source: "ml_official",
        evidenceKey: "ml:category:MLB123",
        contentHash: categoryProofHash,
        rawPayload: "{}",
        staleAt: null,
        capturedAt: new Date("2026-08-02T10:00:00.000Z")
      }
    ]
  };
}

function profile(code: string) {
  return {
    productCode: code,
    brand: "Marca A",
    brandDemandSelected: false,
    garmentType: "Legging",
    audience: "Feminino Plus Size",
    fabricLine: null,
    sizes: ["G1", "G2"],
    colors: ["Preto"],
    features: []
  };
}

function normalizedAnalysis(
  overrides: Record<string, unknown> = {},
  summaryPrerequisiteHash = prerequisiteHash(categoryEvidences("item-1").contentHash)
) {
  return JSON.stringify({
    official: {
      categoryStatus: "confirmed",
      schemaVersion: "official-normalized-v1",
      prerequisiteHash: summaryPrerequisiteHash,
      capturedAt: "2026-08-01T12:00:00.000Z",
      evidenceCount: 8,
      highlightsStatus: "available",
      trendsStatus: "available",
      highlights: [{
        id: "MLB123",
        position: 1,
        type: "PRODUCT",
        name: "Legging feminina plus size",
        familyName: "Legging",
        domainId: "MLB-LEGGINGS",
        detailAvailability: "available"
      }],
      trends: [],
      ...overrides
    },
    publicCaptureStatus: "captured",
    recommendationStatus: "not_evaluated"
  });
}

function comparable(index: number) {
  return {
    id: `c-${index}`,
    queryId: queries[index % queries.length].id,
    queryLinks: [],
    price: 100 + index,
    sellerId: `seller-${index}`,
    sponsored: false,
    catalogListing: false,
    fullShipping: false,
    freeShipping: false,
    included: true,
    reviewedAt: new Date("2026-08-02T12:00:00.000Z"),
    reviewedByEmail: "admin@example.com"
  };
}

function item(index: number, overrides: Record<string, unknown> = {}) {
  const code = `P-${String(index + 1).padStart(3, "0")}`;
  const itemId = `item-${index + 1}`;
  const confirmed = profile(code);
  const category = categoryEvidences(itemId);
  return {
    id: itemId,
    batchId: "study-1",
    createdAt: new Date(1_700_000_000_000 + index),
    inputName: `Produto ${index + 1}`,
    sourceCode: code,
    brand: "Marca A",
    segment: "Feminino Plus Size",
    garmentType: "Legging",
    fabricLine: null,
    sizesJson: '["G1","G2"]',
    colorsJson: '["Preto"]',
    rawRow: JSON.stringify({ notes: "" }),
    photoStatus: "confirmed",
    currentPhotoEvidenceHash: photoHash,
    profileJson: JSON.stringify(confirmed),
    categoryId: "MLB123",
    categoryStatus: "confirmed",
    researchStatus: "review",
    researchPrerequisiteHash: prerequisiteHash(category.contentHash),
    analysis: normalizedAnalysis({}, prerequisiteHash(category.contentHash)),
    demandLevel: null,
    competitionLevel: null,
    priceEvidenceJson: null,
    evidenceConfidence: null,
    conclusion: null,
    conclusionReasons: null,
    score: null,
    researchQueries: queries.map((query) => ({ ...query })),
    evidences: [
      { source: "catalog", evidenceKey: `catalog-photo:item-${index + 1}`, contentHash: photoHash, rawPayload: null, staleAt: null },
      {
        source: "photo_observation",
        evidenceKey: `profile-confirmation:item-${index + 1}`,
        contentHash: confirmationHash,
        rawPayload: JSON.stringify({
          profile: confirmed,
          queries: queries.map(({ queryText, purpose }) => ({ text: queryText, purpose })),
          photoEvidenceHash: photoHash
        }),
        staleAt: null
      },
      ...category.rows
    ],
    comparables: Array.from({ length: 15 }, (_, comparableIndex) => comparable(comparableIndex)),
    ...overrides
  };
}

function study(overrides: Record<string, unknown> = {}) {
  const items = Array.from({ length: 30 }, (_, index) => item(index));
  return {
    id: "study-1",
    projectId: "project-1",
    userId: "admin-1",
    studyType: "catalog_opportunity",
    name: "Piloto",
    status: "review",
    targetCount: 30,
    sampleManifest: JSON.stringify(items.map((entry, index) => ({
      sourceCode: entry.sourceCode,
      sampleOrder: index + 1
    }))),
    snapshotCompletedAt: new Date("2026-08-02T12:00:00.000Z"),
    updatedAt: new Date("2026-08-02T12:00:00.000Z"),
    createdAt: new Date("2026-08-01T12:00:00.000Z"),
    items,
    ...overrides
  };
}

function completionDatabase(initial: ReturnType<typeof study>, conflictItemId: string | null = null) {
  const state = { batch: structuredClone(initial) };
  const itemUpdates = vi.fn();
  const batchUpdates = vi.fn();
  const batchFindFirst = vi.fn();
  const transaction = vi.fn(async (operation: (tx: unknown) => Promise<unknown>, options?: unknown) => {
    const draft = structuredClone(state.batch);
    const tx = {
      sourcingBatch: {
        findFirst: batchFindFirst.mockResolvedValue(draft),
        updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          batchUpdates({ where, data });
          if (draft.status !== where.status || draft.updatedAt.getTime() !== (where.updatedAt as Date).getTime()) return { count: 0 };
          Object.assign(draft, data, { updatedAt: now });
          return { count: 1 };
        })
      },
      sourcingItem: {
        updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          itemUpdates({ where, data });
          const current = draft.items.find((candidate) => candidate.id === where.id);
          if (!current || current.id === conflictItemId || current.researchStatus !== where.researchStatus ||
            current.profileJson !== where.profileJson || current.researchPrerequisiteHash !== where.researchPrerequisiteHash ||
            current.currentPhotoEvidenceHash !== where.currentPhotoEvidenceHash) return { count: 0 };
          Object.assign(current, data);
          return { count: 1 };
        })
      }
    };
    const result = await operation(tx);
    state.batch = draft;
    return result;
  });
  return { database: { $transaction: transaction } as never, state, transaction, itemUpdates, batchUpdates, batchFindFirst };
}

const completionInput = {
  batchId: "study-1",
  projectId: "project-1",
  userId: "admin-1",
  now
};

describe("deriveOpportunityDecisionForCompletion", () => {
  it("não fabrica demanda quando sinais persistidos não comprovam comparabilidade", () => {
    const record = item(0, {
      analysis: normalizedAnalysis({
        highlights: [{
          id: "MLB123",
          position: 1,
          type: "ITEM",
          name: null,
          familyName: null,
          domainId: null,
          detailAvailability: "not_requested"
        }],
        trends: [{ keyword: "moda fitness", rank: 2, group: "growing" }]
      })
    });

    const result = deriveOpportunityDecisionForCompletion(record as never);

    expect(result).toMatchObject({ ok: true, decision: { demandLevel: "insufficient" } });
    if (result.ok) {
      expect(result.decision.conclusionReasons.inputs.highlights).toEqual([{ position: 1, match: "not_comparable", comparabilityConfirmed: false }]);
      expect(result.decision.conclusionReasons.inputs.trends).toEqual([{ specificTerm: false, match: "not_comparable", comparabilityConfirmed: false }]);
    }
  });

  it("calcula consistencia pela uniao das origens muitos-para-muitos e queryId legado", () => {
    const record = item(0, {
      comparables: Array.from({ length: 15 }, (_, index) => ({
        ...comparable(index),
        queryId: "q1",
        queryLinks: index === 0 ? queries.map(({ id }) => ({ queryId: id })) : [{ queryId: "q1" }]
      }))
    });

    const result = deriveOpportunityDecisionForCompletion(record as never);

    expect(result).toMatchObject({
      ok: true,
      decision: {
        confidence: "high",
        conclusionReasons: { inputs: { queryConsistency: "consistent" } }
      }
    });
  });

  it("mantem demanda moderada alcancavel sem transformar diferenca de mercado em atributo ambiguo", () => {
    const record = item(0, {
      analysis: normalizedAnalysis({
        highlights: [{
          id: "MLB123",
          position: 3,
          type: "ITEM",
          name: "Legging plus size com bolso",
          familyName: null,
          domainId: "MLB-LEGGINGS",
          detailAvailability: "available"
        }]
      })
    });

    const result = deriveOpportunityDecisionForCompletion(record as never);

    expect(result).toMatchObject({
      ok: true,
      decision: {
        demandLevel: "moderate",
        conclusion: "small_batch_test",
        conclusionReasons: { inputs: { attributesAmbiguous: false } }
      }
    });
  });
});

describe("completeOpportunityStudy", () => {
  it("persiste as 30 decisões e conclui atomicamente antes de permitir CSV", async () => {
    const fixture = completionDatabase(study());

    const result = await completeOpportunityStudy(completionInput, fixture.database);

    expect(result).toEqual({ ok: true, status: "completed", idempotent: false, updatedItems: 30 });
    expect(fixture.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(fixture.batchFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        items: expect.objectContaining({
          select: expect.objectContaining({
            evidences: expect.objectContaining({
              where: { OR: [
                { source: "catalog" },
                { evidenceKey: { startsWith: "profile-confirmation:" } },
                { evidenceKey: { startsWith: "category-confirmation:" } },
                { evidenceKey: { startsWith: "category-correction:" } },
                { source: "ml_official_category_validation" },
                { source: "ml_official", evidenceKey: { startsWith: "ml:category:" } }
              ] }
            })
          })
        })
      })
    }));
    expect(fixture.itemUpdates).toHaveBeenCalledTimes(30);
    expect(fixture.batchUpdates).toHaveBeenCalledTimes(1);
    expect(fixture.state.batch.status).toBe("completed");
    expect(fixture.state.batch.items.every((entry) => entry.researchStatus === "completed")).toBe(true);
    expect(fixture.state.batch.items[0]).toMatchObject({
      demandLevel: "strong",
      competitionLevel: "medium",
      evidenceConfidence: "high",
      conclusion: "investigate_first",
      score: null
    });
    expect(JSON.parse(fixture.state.batch.items[0].priceEvidenceJson!)).toMatchObject({ min: 100, max: 114 });
    expect(JSON.parse(fixture.state.batch.items[0].conclusionReasons!)).toMatchObject({ policyVersion: "pilot-v1" });

    const csv = buildOpportunityReport(fixture.state.batch as never);
    expect(csv).toContain("P-001,Produto 1,Marca A,Feminino Plus Size,Legging,Forte,Média,100");
    expect(csv).toContain(",Alta,Investigar primeiro,");
    expect(csv).toContain("Faixa de preços concentrada");
    expect(csv).not.toContain("competition:alert:");
  });

  it.each([
    ["partial", () => study({ status: "partial" }), "study_not_ready"],
    ["snapshot ausente", () => study({ snapshotCompletedAt: null }), "study_not_ready"],
    ["amostra incompleta", () => study({ items: Array.from({ length: 29 }, (_, index) => item(index)) }), "sample_invalid"],
    ["comparável pendente", () => {
      const value = study();
      (value.items[0].comparables[0] as { included: boolean | null }).included = null;
      return value;
    }, "comparables_pending"],
    ["revisão sem ator/data", () => {
      const value = study();
      (value.items[0].comparables[0] as { reviewedAt: Date | null }).reviewedAt = null;
      return value;
    }, "comparables_pending"],
    ["pré-requisito stale", () => {
      const value = study();
      value.items[0].researchPrerequisiteHash = "stale";
      return value;
    }, "prerequisite_incomplete"],
    ["summary oficial ausente", () => {
      const value = study();
      (value.items[0] as { analysis: string | null }).analysis = null;
      return value;
    }, "official_summary_invalid"],
    ["summary oficial de outro pre-requisito", () => {
      const value = study();
      value.items[0].analysis = normalizedAnalysis({ prerequisiteHash: "e".repeat(64) });
      return value;
    }, "official_summary_invalid"],
    ["categoria fora do contrato", () => {
      const value = study();
      value.items[0].categoryStatus = "bogus";
      value.items[0].analysis = normalizedAnalysis({ categoryStatus: "bogus" });
      value.items[0].researchPrerequisiteHash = prerequisiteHash(null);
      return value;
    }, "official_summary_invalid"],
    ["categoria confirmada sem revisão humana auditada", () => {
      const value = study();
      value.items[0].evidences = value.items[0].evidences.filter((evidence) => !evidence.evidenceKey.startsWith("category-"));
      return value;
    }, "prerequisite_incomplete"],
    ["categoria confirmada somente por revisão humana obsoleta", () => {
      const value = study();
      const audit = value.items[0].evidences.find((evidence) => evidence.evidenceKey.startsWith("category-"));
      if (audit) (audit as { staleAt: Date | null }).staleAt = new Date("2026-08-02T12:00:00.000Z");
      return value;
    }, "prerequisite_incomplete"]
  ])("bloqueia %s sem persistir decisões", async (_label, buildStudy, code) => {
    const fixture = completionDatabase(buildStudy() as ReturnType<typeof study>);

    const result = await completeOpportunityStudy(completionInput, fixture.database);

    expect(result).toMatchObject({ ok: false, code });
    expect(fixture.itemUpdates).not.toHaveBeenCalled();
    expect(fixture.batchUpdates).not.toHaveBeenCalled();
    expect(fixture.state.batch.status).not.toBe("completed");
  });

  it("é idempotente depois de completed sem regravar decisões", async () => {
    const fixture = completionDatabase(study({ status: "completed" }));

    const result = await completeOpportunityStudy(completionInput, fixture.database);

    expect(result).toEqual({ ok: true, status: "completed", idempotent: true, updatedItems: 0 });
    expect(fixture.itemUpdates).not.toHaveBeenCalled();
    expect(fixture.batchUpdates).not.toHaveBeenCalled();
  });

  it("faz rollback quando o fence de um item detecta mudança concorrente", async () => {
    const fixture = completionDatabase(study(), "item-17");

    const result = await completeOpportunityStudy(completionInput, fixture.database);

    expect(result).toMatchObject({ ok: false, code: "concurrent_change" });
    expect(fixture.state.batch.status).toBe("review");
    expect(fixture.state.batch.items.every((entry) => entry.demandLevel === null)).toBe(true);
    expect(fixture.batchUpdates).not.toHaveBeenCalled();
  });
});
