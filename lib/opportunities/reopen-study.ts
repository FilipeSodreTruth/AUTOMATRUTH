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
};

type ReopenFailureCode =
  | "reason_invalid"
  | "study_not_found"
  | "study_not_completed"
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

export async function reopenOpportunityStudy(
  input: {
    batchId: string;
    projectId: string;
    userId: string;
    actor: { id: string; email: string };
    reason: string;
    now?: Date;
  },
  database: typeof prisma = prisma
): Promise<ReopenOpportunityStudyResult> {
  const reason = normalizedReason(input.reason);
  if (!reason) return failure("reason_invalid", "Informe um motivo entre 10 e 500 caracteres.");
  const reopenedAt = input.now ?? new Date();

  return database.$transaction(async (tx) => {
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
            score: true
          }
        }
      }
    });
    if (!study) return failure("study_not_found", "Estudo nao encontrado.");
    if (study.status !== "completed") {
      return failure("study_not_completed", "Somente um estudo concluido pode ser reaberto.");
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
        researchLeaseStartedAt: null
      }
    });
    if (reset.count !== study.items.length) {
      throw new Error("study_reopen_item_count_changed");
    }

    const priorDecisionDigest = createHash("sha256").update(JSON.stringify(study.items)).digest("hex");
    const payload = {
      evidenceType: "study_reopen",
      batchId: study.id,
      previousStatus: study.status,
      previousSnapshotCompletedAt: study.snapshotCompletedAt?.toISOString() ?? null,
      reason,
      actor: { id: input.actor.id, email: input.actor.email },
      reopenedAt: reopenedAt.toISOString(),
      priorDecisionDigest,
      priorPolicyVersions: policyVersions(study.items),
      resetItemCount: reset.count
    };
    const rawPayload = JSON.stringify(payload);
    const contentHash = createHash("sha256").update(rawPayload).digest("hex");
    const evidenceKey = `study-reopen:${study.id}:${contentHash.slice(0, 16)}`;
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
    return { ok: true, status: "review", resetItems: reset.count, evidenceKey };
  }, { isolationLevel: "Serializable" });
}
