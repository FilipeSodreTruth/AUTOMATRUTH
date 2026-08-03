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
        score: 92,
        finalistProductReviewId: "review-1"
      },
      {
        id: "item-2",
        demandLevel: "moderate",
        competitionLevel: "high",
        priceEvidenceJson: '{"median":119}',
        evidenceConfidence: "medium",
        conclusion: "small_batch_test",
        conclusionReasons: '{"policyVersion":"pilot-v1","reasons":["y"]}',
        score: null,
        finalistProductReviewId: null
      }
    ]
  };
}

function database(options: {
  status?: string;
  casCount?: number;
  productReviewCount?: number;
  study?: ReturnType<typeof completedStudy>;
  transactionErrors?: unknown[];
} = {}) {
  const study = options.study ?? completedStudy();
  let status = options.status ?? "completed";
  const evidences: Array<Record<string, unknown>> = [];
  const batchUpdateMany = vi.fn().mockImplementation(async () => {
    const count = options.casCount ?? (status === "completed" ? 1 : 0);
    if (count === 1) status = "review";
    return { count };
  });
  const itemUpdateMany = vi.fn().mockResolvedValue({ count: study.items.length });
  const productReviewUpdateMany = vi.fn().mockResolvedValue({ count: options.productReviewCount ?? 1 });
  const marketplacePriceApprovalUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const evidenceCreate = vi.fn().mockImplementation(async ({ data }) => {
    const row = { id: `audit-${evidences.length + 1}`, ...data };
    evidences.push(row);
    return row;
  });
  const evidenceFindFirst = vi.fn().mockImplementation(async ({ where }) =>
    evidences.find((evidence) => evidence.batchId === where.batchId && evidence.evidenceKey === where.evidenceKey) ?? null
  );
  const errors = [...(options.transactionErrors ?? [])];
  const transaction = vi.fn(async (operation: (tx: unknown) => Promise<unknown>, txOptions?: unknown) => {
    const error = errors.shift();
    if (error) throw error;
    return operation({
      sourcingBatch: {
        findFirst: vi.fn().mockImplementation(async () => ({ ...study, status })),
        updateMany: batchUpdateMany
      },
      sourcingItem: { updateMany: itemUpdateMany },
      productReview: { updateMany: productReviewUpdateMany },
      marketplacePriceApproval: { updateMany: marketplacePriceApprovalUpdateMany },
      sourcingEvidence: { findFirst: evidenceFindFirst, create: evidenceCreate }
    });
  });
  return {
    database: { sourcingEvidence: { findFirst: evidenceFindFirst }, $transaction: transaction } as never,
    transaction,
    batchUpdateMany,
    itemUpdateMany,
    productReviewUpdateMany,
    marketplacePriceApprovalUpdateMany,
    evidenceCreate,
    evidenceFindFirst,
    evidences
  };
}

const input = {
  batchId: "study-1",
  projectId: "project-1",
  userId: "admin-1",
  actor: { id: "admin-1", email: "admin@example.com" },
  operationId: "550e8400-e29b-41d4-a716-446655440000",
  reason: "Corrigir a categoria confirmada",
  now
};

describe("reopenOpportunityStudy", () => {
  it("reabre completed por CAS serializável, revoga o snapshot e limpa somente decisões derivadas", async () => {
    const fixture = database();

    const result = await reopenOpportunityStudy(input, fixture.database);

    expect(result).toMatchObject({
      ok: true,
      status: "review",
      resetItems: 2,
      evidenceKey: "study-reopen:study-1:550e8400-e29b-41d4-a716-446655440000"
    });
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
        researchLeaseStartedAt: null,
        finalistProductReviewId: null
      }
    });
    expect(fixture.productReviewUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "review-1",
        projectId: "project-1",
        rowId: "opportunity-item-1"
      },
      data: { status: "stale" }
    });
    expect(fixture.marketplacePriceApprovalUpdateMany).toHaveBeenCalledWith({
      where: {
        projectId: "project-1",
        productReviewId: { in: ["review-1"] },
        status: "approved"
      },
      data: { status: "stale", invalidatedAt: now }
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
      operationId: input.operationId,
      batchId: "study-1",
      previousStatus: "completed",
      previousSnapshotCompletedAt: "2026-08-02T17:00:00.000Z",
      reason: "Corrigir a categoria confirmada",
      actor: { id: "admin-1", email: "admin@example.com" },
      reopenedAt: now.toISOString(),
      priorDecisionDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
      priorPolicyVersions: ["pilot-v1"],
      resetItemCount: 2,
      linkedFinalistProductReviewIds: ["review-1"],
      revokedFinalistProductReviewIds: ["review-1"],
      missingFinalistProductReviewIds: []
    });
    expect(payload.priorDecisionDigest).toBe(createHash("sha256").update(JSON.stringify(completedStudy().items)).digest("hex"));
    expect(create).toMatchObject({
      batchId: "study-1",
      itemId: null,
      queryId: null,
      source: "human_correction",
      evidenceKey: `study-reopen:study-1:${input.operationId}`,
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      capturedAt: now,
      staleAt: null
    });
    expect(create.contentHash).toBe(createHash("sha256").update(create.rawPayload).digest("hex"));
    expect(create.rawPayload).not.toMatch(/token|password|secret|authorization/i);
  });

  it("desanexa finalista já ausente ou movido e audita sem invalidar aprovações de outro produto", async () => {
    const fixture = database({ productReviewCount: 0 });

    const result = await reopenOpportunityStudy(input, fixture.database);

    expect(result).toMatchObject({ ok: true, status: "review", resetItems: 2 });
    expect(fixture.itemUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ finalistProductReviewId: null })
    }));
    expect(fixture.marketplacePriceApprovalUpdateMany).not.toHaveBeenCalled();
    const payload = JSON.parse(fixture.evidenceCreate.mock.calls[0][0].data.rawPayload);
    expect(payload).toMatchObject({
      linkedFinalistProductReviewIds: ["review-1"],
      revokedFinalistProductReviewIds: [],
      missingFinalistProductReviewIds: ["review-1"]
    });
  });

  it.each(["review-1", ""])("recusa vínculo finalista duplicado %j antes de qualquer write", async (duplicateId) => {
    const conflictingStudy = completedStudy();
    conflictingStudy.items[0].finalistProductReviewId = duplicateId;
    conflictingStudy.items[1].finalistProductReviewId = duplicateId;
    const fixture = database({ study: conflictingStudy });

    const result = await reopenOpportunityStudy(input, fixture.database);

    expect(result).toMatchObject({ ok: false, code: "finalist_link_conflict" });
    expect(fixture.batchUpdateMany).not.toHaveBeenCalled();
    expect(fixture.productReviewUpdateMany).not.toHaveBeenCalled();
    expect(fixture.marketplacePriceApprovalUpdateMany).not.toHaveBeenCalled();
    expect(fixture.itemUpdateMany).not.toHaveBeenCalled();
    expect(fixture.evidenceCreate).not.toHaveBeenCalled();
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

  it("retry da mesma operationId retorna o audit original e preserva o primeiro motivo", async () => {
    const fixture = database();
    const first = await reopenOpportunityStudy(input, fixture.database);
    const second = await reopenOpportunityStudy({
      ...input,
      reason: "Motivo diferente enviado no retry",
      now: new Date("2026-08-02T19:00:00.000Z")
    }, fixture.database);

    expect(second).toEqual(first);
    expect(fixture.batchUpdateMany).toHaveBeenCalledTimes(1);
    expect(fixture.itemUpdateMany).toHaveBeenCalledTimes(1);
    expect(fixture.evidenceCreate).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fixture.evidences[0].rawPayload)).reason).toBe("Corrigir a categoria confirmada");
  });

  it("após P2034 reencontra a operation evidence vencedora e não repete reset", async () => {
    const winner = database();
    const winnerResult = await reopenOpportunityStudy(input, winner.database);
    const audit = winner.evidences[0];
    const evidenceFindFirst = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(audit);
    const transaction = vi.fn().mockRejectedValue(Object.assign(new Error("write conflict"), { code: "P2034" }));
    const databaseWithConflict = {
      sourcingEvidence: { findFirst: evidenceFindFirst },
      $transaction: transaction
    } as never;

    const result = await reopenOpportunityStudy(input, databaseWithConflict);

    expect(result).toEqual(winnerResult);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("P2034 sem audit visível faz retry bounded e conclui uma única operação", async () => {
    const fixture = database({
      transactionErrors: [Object.assign(new Error("write conflict"), { code: "P2034" })]
    });

    const result = await reopenOpportunityStudy(input, fixture.database);

    expect(result).toMatchObject({ ok: true, evidenceKey: `study-reopen:study-1:${input.operationId}` });
    expect(fixture.transaction).toHaveBeenCalledTimes(2);
    expect(fixture.evidenceCreate).toHaveBeenCalledTimes(1);
  });

  it("operationIds diferentes têm um único vencedor e a segunda recebe conflito", async () => {
    const fixture = database();
    const winner = await reopenOpportunityStudy(input, fixture.database);
    const loser = await reopenOpportunityStudy({
      ...input,
      operationId: "550e8400-e29b-41d4-a716-446655440001"
    }, fixture.database);

    expect(winner.ok).toBe(true);
    expect(loser).toMatchObject({ ok: false, code: "study_not_completed" });
    expect(fixture.evidenceCreate).toHaveBeenCalledTimes(1);
  });
});
