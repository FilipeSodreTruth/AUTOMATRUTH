import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { reopenOpportunityStudy } from "@/lib/opportunities/reopen-study";

const now = new Date("2026-08-02T18:30:00.000Z");

function completedStudy() {
  return {
    id: "study-1",
    projectId: "project-1",
    userId: "admin-1",
    studyType: "catalog_opportunity",
    status: "completed",
    snapshotCompletedAt: new Date("2026-08-02T17:00:00.000Z"),
    updatedAt: new Date("2026-08-02T17:05:00.000Z"),
    items: [
      {
        id: "item-1",
        demandLevel: "strong",
        competitionLevel: "medium",
        priceEvidenceJson: '{"median":99}',
        evidenceConfidence: "high",
        conclusion: "investigate_first",
        conclusionReasons: '{"policyVersion":"pilot-v1","reasons":["x"]}',
        score: 92
      },
      {
        id: "item-2",
        demandLevel: "moderate",
        competitionLevel: "high",
        priceEvidenceJson: '{"median":119}',
        evidenceConfidence: "medium",
        conclusion: "small_batch_test",
        conclusionReasons: '{"policyVersion":"pilot-v1","reasons":["y"]}',
        score: null
      }
    ]
  };
}

function database(options: { status?: string; casCount?: number } = {}) {
  const study = { ...completedStudy(), status: options.status ?? "completed" };
  const batchUpdateMany = vi.fn().mockResolvedValue({ count: options.casCount ?? 1 });
  const itemUpdateMany = vi.fn().mockResolvedValue({ count: study.items.length });
  const evidenceCreate = vi.fn().mockImplementation(async ({ data }) => ({ id: "audit-1", ...data }));
  const transaction = vi.fn(async (operation: (tx: unknown) => Promise<unknown>, txOptions?: unknown) => operation({
    sourcingBatch: {
      findFirst: vi.fn().mockResolvedValue(study),
      updateMany: batchUpdateMany
    },
    sourcingItem: { updateMany: itemUpdateMany },
    sourcingEvidence: { create: evidenceCreate }
  }));
  return {
    database: { $transaction: transaction } as never,
    transaction,
    batchUpdateMany,
    itemUpdateMany,
    evidenceCreate
  };
}

const input = {
  batchId: "study-1",
  projectId: "project-1",
  userId: "admin-1",
  actor: { id: "admin-1", email: "admin@example.com" },
  reason: "Corrigir a categoria confirmada",
  now
};

describe("reopenOpportunityStudy", () => {
  it("reabre completed por CAS serializável, revoga o snapshot e limpa somente decisões derivadas", async () => {
    const fixture = database();

    const result = await reopenOpportunityStudy(input, fixture.database);

    expect(result).toMatchObject({ ok: true, status: "review", resetItems: 2, evidenceKey: expect.stringMatching(/^study-reopen:study-1:/) });
    expect(fixture.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(fixture.batchUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "study-1",
        projectId: "project-1",
        userId: "admin-1",
        studyType: "catalog_opportunity",
        status: "completed",
        updatedAt: new Date("2026-08-02T17:05:00.000Z")
      },
      data: { status: "review", snapshotCompletedAt: null }
    });
    expect(fixture.itemUpdateMany).toHaveBeenCalledWith({
      where: { batchId: "study-1" },
      data: {
        demandLevel: null,
        competitionLevel: null,
        priceEvidenceJson: null,
        evidenceConfidence: null,
        conclusion: null,
        conclusionReasons: null,
        score: null,
        researchStatus: "review",
        researchLeaseGeneration: { increment: 1 },
        researchLeaseStartedAt: null
      }
    });
  });

  it("grava evidência append-only com ator, motivo, estado anterior e digest verificável sem secrets", async () => {
    const fixture = database();

    const result = await reopenOpportunityStudy(input, fixture.database);

    expect(result.ok).toBe(true);
    const create = fixture.evidenceCreate.mock.calls[0][0].data;
    const payload = JSON.parse(create.rawPayload);
    expect(payload).toEqual({
      evidenceType: "study_reopen",
      batchId: "study-1",
      previousStatus: "completed",
      previousSnapshotCompletedAt: "2026-08-02T17:00:00.000Z",
      reason: "Corrigir a categoria confirmada",
      actor: { id: "admin-1", email: "admin@example.com" },
      reopenedAt: now.toISOString(),
      priorDecisionDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
      priorPolicyVersions: ["pilot-v1"],
      resetItemCount: 2
    });
    expect(payload.priorDecisionDigest).toBe(createHash("sha256").update(JSON.stringify(completedStudy().items)).digest("hex"));
    expect(create).toMatchObject({
      batchId: "study-1",
      itemId: null,
      queryId: null,
      source: "human_correction",
      evidenceKey: expect.stringMatching(/^study-reopen:study-1:[a-f0-9]{16}$/),
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      capturedAt: now,
      staleAt: null
    });
    expect(create.contentHash).toBe(createHash("sha256").update(create.rawPayload).digest("hex"));
    expect(create.rawPayload).not.toMatch(/token|password|secret|authorization/i);
  });

  it.each([
    ["curto", "corrigir", "reason_invalid"],
    ["controle", "corrigir\u0000 categoria", "reason_invalid"],
    ["não concluído", "Corrigir a categoria confirmada", "study_not_completed"]
  ])("recusa motivo/estado %s sem qualquer write", async (_label, reason, code) => {
    const fixture = database({ status: _label === "não concluído" ? "review" : "completed" });

    const result = await reopenOpportunityStudy({ ...input, reason }, fixture.database);

    expect(result).toMatchObject({ ok: false, code });
    expect(fixture.batchUpdateMany).not.toHaveBeenCalled();
    expect(fixture.itemUpdateMany).not.toHaveBeenCalled();
    expect(fixture.evidenceCreate).not.toHaveBeenCalled();
  });

  it("faz rollback lógico quando o status muda entre leitura e CAS", async () => {
    const fixture = database({ casCount: 0 });

    const result = await reopenOpportunityStudy(input, fixture.database);

    expect(result).toMatchObject({ ok: false, code: "concurrent_change" });
    expect(fixture.itemUpdateMany).not.toHaveBeenCalled();
    expect(fixture.evidenceCreate).not.toHaveBeenCalled();
  });
});
