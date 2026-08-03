import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";

type ReopenDecisionSnapshot = {
  id: string;
  demandLevel: string | null;
  competitionLevel: string | null;
  priceEvidenceJson: string | null;
  evidenceConfidence: string | null;
  conclusion: string | null;
  conclusionReasons: string | null;
  score: number | null;
  finalistProductReviewId: string | null;
};

type ReopenFailureCode =
  | "reason_invalid"
  | "operation_invalid"
  | "study_not_found"
  | "study_not_completed"
  | "finalist_link_conflict"
  | "concurrent_change";

export type ReopenOpportunityStudyResult =
  | { ok: true; status: "review"; resetItems: number; evidenceKey: string }
  | { ok: false; code: ReopenFailureCode; error: string };

function failure(code: ReopenFailureCode, error: string): ReopenOpportunityStudyResult {
  return { ok: false, code, error };
}

function normalizedReason(value: string): string | null {
  const reason = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (reason.length < 10 || reason.length > 500 || /[\u0000-\u001f\u007f]/u.test(reason)) return null;
  return reason;
}

function normalizedOperationId(value: string): string | null {
  const operationId = typeof value === "string" ? value.trim() : "";
  return /^[A-Za-z0-9_-]{16,80}$/.test(operationId) ? operationId : null;
}

function isWriteConflict(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && !Array.isArray(error) &&
    (error as { code?: unknown }).code === "P2034");
}

type ReopenAudit = {
  evidenceKey: string;
  rawPayload: string | null;
  contentHash: string;
};

function resultFromAudit(audit: ReopenAudit | null, batchId: string, operationId: string): ReopenOpportunityStudyResult | null {
  if (!audit?.rawPayload || createHash("sha256").update(audit.rawPayload).digest("hex") !== audit.contentHash) return null;
  try {
    const parsed: unknown = JSON.parse(audit.rawPayload);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const payload = parsed as Record<string, unknown>;
    if (payload.evidenceType !== "study_reopen" || payload.batchId !== batchId || payload.operationId !== operationId ||
      !Number.isSafeInteger(payload.resetItemCount) || (payload.resetItemCount as number) < 0) return null;
    return {
      ok: true,
      status: "review",
      resetItems: payload.resetItemCount as number,
      evidenceKey: audit.evidenceKey
    };
  } catch {
    return null;
  }
}

async function findOperationAudit(
  database: Pick<typeof prisma, "sourcingEvidence">,
  input: { batchId: string; projectId: string; userId: string; operationId: string }
): Promise<ReopenAudit | null> {
  return database.sourcingEvidence.findFirst({
    where: {
      batchId: input.batchId,
      evidenceKey: `study-reopen:${input.batchId}:${input.operationId}`,
      source: "human_correction",
      batch: {
        projectId: input.projectId,
        userId: input.userId,
        studyType: "catalog_opportunity"
      }
    },
    select: { evidenceKey: true, rawPayload: true, contentHash: true }
  });
}

function policyVersions(items: ReopenDecisionSnapshot[]): string[] {
  const versions = new Set<string>();
  for (const item of items) {
    try {
      const parsed: unknown = JSON.parse(item.conclusionReasons ?? "null");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      const version = (parsed as { policyVersion?: unknown }).policyVersion;
      if (typeof version === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(version)) versions.add(version);
    } catch {
      // The digest below still preserves the exact previous value for audit.
    }
  }
  return [...versions].sort();
}

function hasConflictingFinalistLinks(items: ReopenDecisionSnapshot[]): boolean {
  const linkedProductReviewIds = new Set<string>();
  for (const item of items) {
    const productReviewId = item.finalistProductReviewId;
    if (productReviewId === null) continue;
    if (linkedProductReviewIds.has(productReviewId)) return true;
    linkedProductReviewIds.add(productReviewId);
  }
  return false;
}

export async function reopenOpportunityStudy(
  input: {
    batchId: string;
    projectId: string;
    userId: string;
    actor: { id: string; email: string };
    operationId: string;
    reason: string;
    now?: Date;
  },
  database: typeof prisma = prisma
): Promise<ReopenOpportunityStudyResult> {
  const reason = normalizedReason(input.reason);
  if (!reason) return failure("reason_invalid", "Informe um motivo entre 10 e 500 caracteres.");
  const operationId = normalizedOperationId(input.operationId);
  if (!operationId) return failure("operation_invalid", "Informe uma operacao de reabertura valida.");
  const reopenedAt = input.now ?? new Date();

  const priorAudit = resultFromAudit(await findOperationAudit(database, {
    batchId: input.batchId,
    projectId: input.projectId,
    userId: input.userId,
    operationId
  }), input.batchId, operationId);
  if (priorAudit) return priorAudit;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await database.$transaction(async (tx) => {
        const existingAudit = resultFromAudit(await findOperationAudit(tx, {
          batchId: input.batchId,
          projectId: input.projectId,
          userId: input.userId,
          operationId
        }), input.batchId, operationId);
        if (existingAudit) return existingAudit;
        const study = await tx.sourcingBatch.findFirst({
          where: {
            id: input.batchId,
            projectId: input.projectId,
            userId: input.userId,
            studyType: "catalog_opportunity"
          },
          select: {
            id: true,
            projectId: true,
            userId: true,
            studyType: true,
            status: true,
            snapshotCompletedAt: true,
            updatedAt: true,
            items: {
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              select: {
                id: true,
                demandLevel: true,
                competitionLevel: true,
                priceEvidenceJson: true,
                evidenceConfidence: true,
                conclusion: true,
                conclusionReasons: true,
                score: true,
                finalistProductReviewId: true
              }
            }
          }
        });
        if (!study) return failure("study_not_found", "Estudo nao encontrado.");
        if (study.status !== "completed") {
          return failure("study_not_completed", "Somente um estudo concluido pode ser reaberto.");
        }
        if (hasConflictingFinalistLinks(study.items)) {
          return failure(
            "finalist_link_conflict",
            "O estudo possui vinculos finalistas conflitantes e nao pode ser reaberto automaticamente."
          );
        }

        const reopened = await tx.sourcingBatch.updateMany({
          where: {
            id: study.id,
            projectId: input.projectId,
            userId: input.userId,
            studyType: "catalog_opportunity",
            status: "completed",
            updatedAt: study.updatedAt
          },
          data: { status: "review", snapshotCompletedAt: null }
        });
        if (reopened.count !== 1) {
          return failure("concurrent_change", "O estudo mudou durante a reabertura; recarregue e tente novamente.");
        }

        const linkedFinalists = study.items.flatMap((item) => item.finalistProductReviewId !== null
          ? [{ itemId: item.id, productReviewId: item.finalistProductReviewId }]
          : []);
        const linkedFinalistProductReviewIds = [...new Set(
          linkedFinalists.map((finalist) => finalist.productReviewId)
        )].sort();
        const revokedProductReviewIds: string[] = [];
        const missingProductReviewIds: string[] = [];
        for (const finalist of linkedFinalists) {
          const revoked = await tx.productReview.updateMany({
            where: {
              id: finalist.productReviewId,
              projectId: input.projectId,
              rowId: `opportunity-${finalist.itemId}`
            },
            data: { status: "stale" }
          });
          if (revoked.count === 1) revokedProductReviewIds.push(finalist.productReviewId);
          else if (revoked.count === 0) missingProductReviewIds.push(finalist.productReviewId);
          else throw new Error("study_reopen_finalist_count_invalid");
        }
        const revokedFinalistProductReviewIds = [...new Set(revokedProductReviewIds)].sort();
        const missingFinalistProductReviewIds = [...new Set(missingProductReviewIds)].sort();
        if (revokedFinalistProductReviewIds.length > 0) {
          await tx.marketplacePriceApproval.updateMany({
            where: {
              projectId: input.projectId,
              productReviewId: { in: revokedFinalistProductReviewIds },
              status: "approved"
            },
            data: { status: "stale", invalidatedAt: reopenedAt }
          });
        }

        const reset = await tx.sourcingItem.updateMany({
          where: { batchId: study.id },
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
        if (reset.count !== study.items.length) {
          throw new Error("study_reopen_item_count_changed");
        }

        const priorDecisionDigest = createHash("sha256").update(JSON.stringify(study.items)).digest("hex");
        const payload = {
          evidenceType: "study_reopen",
          operationId,
          batchId: study.id,
          previousStatus: study.status,
          previousSnapshotCompletedAt: study.snapshotCompletedAt?.toISOString() ?? null,
          reason,
          actor: { id: input.actor.id, email: input.actor.email },
          reopenedAt: reopenedAt.toISOString(),
          priorDecisionDigest,
          priorPolicyVersions: policyVersions(study.items),
          resetItemCount: reset.count,
          linkedFinalistProductReviewIds,
          revokedFinalistProductReviewIds,
          missingFinalistProductReviewIds
        };
        const rawPayload = JSON.stringify(payload);
        const contentHash = createHash("sha256").update(rawPayload).digest("hex");
        const evidenceKey = `study-reopen:${study.id}:${operationId}`;
        await tx.sourcingEvidence.create({
          data: {
            batchId: study.id,
            itemId: null,
            queryId: null,
            source: "human_correction",
            evidenceKey,
            rawPayload,
            contentHash,
            capturedAt: reopenedAt,
            staleAt: null
          }
        });
        return { ok: true as const, status: "review" as const, resetItems: reset.count, evidenceKey };
      }, { isolationLevel: "Serializable" });
      if (!result.ok && result.code === "concurrent_change") {
        const concurrentAudit = resultFromAudit(await findOperationAudit(database, {
          batchId: input.batchId,
          projectId: input.projectId,
          userId: input.userId,
          operationId
        }), input.batchId, operationId);
        return concurrentAudit ?? result;
      }
      return result;
    } catch (error) {
      if (!isWriteConflict(error)) throw error;
      const concurrentAudit = resultFromAudit(await findOperationAudit(database, {
        batchId: input.batchId,
        projectId: input.projectId,
        userId: input.userId,
        operationId
      }), input.batchId, operationId);
      if (concurrentAudit) return concurrentAudit;
      if (attempt === 2) {
        return failure("concurrent_change", "O estudo mudou durante a reabertura; recarregue e tente novamente.");
      }
    }
  }
  return failure("concurrent_change", "O estudo mudou durante a reabertura; recarregue e tente novamente.");
}
