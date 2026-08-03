import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import { classifyComparable } from "@/lib/opportunities/comparables";
import type { ApparelOpportunityProfile } from "@/lib/opportunities/profile";
import {
  opportunityPrerequisiteSelect,
  verifyOpportunityBrowserPrerequisites
} from "@/lib/opportunities/browser-prerequisites";
import { sanitizeOfficialEvidence } from "@/lib/opportunities/evidence-safety";

export const dynamic = "force-dynamic";

const JSON_MAX_BYTES = 4_096;
const RAW_DATA_MAX_BYTES = 16_384;

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[]) {
  const keys = Object.keys(value);
  return keys.length === expected.length && keys.every((key) => expected.includes(key));
}

function meaningfulReason(value: unknown): string | null {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value)) return null;
  const reason = value.trim().replace(/\s+/g, " ");
  if (reason.length < 12 || reason.length > 500 || new TextEncoder().encode(reason).byteLength > 1_000) return null;
  const words = reason.match(/[\p{L}]{2,}/gu) ?? [];
  return words.length >= 3 ? reason : null;
}

async function parsePatchBody(request: Request) {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return null;
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0 || length > JSON_MAX_BYTES) return null;
  }
  const text = await request.text().catch(() => "");
  if (!text || new TextEncoder().encode(text).byteLength > JSON_MAX_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !exactKeys(parsed, ["comparableId", "included", "reason"])) return null;
  const reason = meaningfulReason(parsed.reason);
  if (typeof parsed.comparableId !== "string" || !/^[A-Za-z0-9_-]{1,191}$/.test(parsed.comparableId) ||
    typeof parsed.included !== "boolean" || !reason) return null;
  return { comparableId: parsed.comparableId, included: parsed.included, reason };
}

async function loadScopedItem(itemId: string) {
  const user = await getSessionUser();
  if (!user) return { error: jsonError("Nao autenticado.", 401) };
  if (!isAdmin(user)) return { error: jsonError("Apenas administradores podem revisar comparaveis.", 403) };
  const project = await getCurrentProject(user);
  if (!project) return { error: jsonError("Selecione um projeto.", 400) };
  const item = await prisma.sourcingItem.findFirst({
    where: {
      id: itemId,
      batch: { projectId: project.id, userId: user.id, studyType: "catalog_opportunity" }
    },
    select: {
      ...opportunityPrerequisiteSelect,
      batch: { select: { id: true, projectId: true, userId: true, studyType: true, status: true } },
      comparables: {
        orderBy: [{ capturedAt: "asc" }, { id: "asc" }],
        include: { queryLinks: { select: { queryId: true } } }
      }
    }
  });
  if (!item) return { error: jsonError("Item nao encontrado.", 404) };
  if (!verifyOpportunityBrowserPrerequisites(item)) {
    return { error: jsonError("A confirmacao atual do perfil ou suas evidencias nao sao mais validas.", 409) };
  }
  let profile: ApparelOpportunityProfile;
  try {
    profile = JSON.parse(item.profileJson ?? "") as ApparelOpportunityProfile;
  } catch {
    return { error: jsonError("O perfil confirmado nao pode ser interpretado.", 409) };
  }
  return { item, profile, user };
}

function candidateSource(card: { queryId: string | null; mlProductId: string | null; rawData: string | null }) {
  if (card.rawData) {
    try {
      const parsed: unknown = JSON.parse(card.rawData);
      if (isRecord(parsed) && (parsed.source === "public_page" || parsed.source === "ml_official")) return parsed.source;
    } catch {
      // Source is still derived from the immutable relation fields below.
    }
  }
  return card.queryId ? "public_page" : card.mlProductId ? "ml_official" : "public_page";
}

function safeRawData(rawData: string | null): unknown {
  if (!rawData || Buffer.byteLength(rawData, "utf8") > RAW_DATA_MAX_BYTES) return null;
  try {
    return sanitizeOfficialEvidence(JSON.parse(rawData));
  } catch {
    return null;
  }
}

function manualReason(card: { included: boolean | null; inclusionReasons: string | null; exclusionReasons: string | null }) {
  return card.included === true ? card.inclusionReasons : card.included === false ? card.exclusionReasons : null;
}

function manualDecision(card: {
  included: boolean | null;
  inclusionReasons: string | null;
  exclusionReasons: string | null;
  comparisonConfidence: string | null;
  reviewedByEmail: string | null;
  reviewedAt: Date | null;
}) {
  if (typeof card.included !== "boolean" || !card.reviewedByEmail || !card.reviewedAt) return null;
  return {
    included: card.included,
    comparisonConfidence: card.comparisonConfidence,
    reason: manualReason(card),
    reviewedByEmail: card.reviewedByEmail,
    reviewedAt: card.reviewedAt.toISOString()
  };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const url = new URL(request.url);
  const unknownParams = [...url.searchParams.keys()].some((key) => key !== "includeRawData");
  const rawOption = url.searchParams.get("includeRawData");
  if (unknownParams || (rawOption !== null && rawOption !== "true")) {
    return jsonError("Parametros de listagem invalidos.", 400);
  }
  const { id } = await context.params;
  const loaded = await loadScopedItem(id);
  if (loaded.error) return loaded.error;
  const includeRawData = rawOption === "true";
  const comparables = loaded.item!.comparables.map((card) => {
    const autoDecision = classifyComparable(loaded.profile!, card);
    const reviewed = manualDecision(card);
    return {
      id: card.id,
      mlItemId: card.mlItemId,
      mlProductId: card.mlProductId,
      permalink: card.permalink,
      title: card.title,
      price: card.price,
      sellerId: card.sellerId,
      position: card.position,
      sponsored: card.sponsored,
      catalogListing: card.catalogListing,
      fullShipping: card.fullShipping,
      freeShipping: card.freeShipping,
      queryIds: [...new Set([
        card.queryId,
        ...(card.queryLinks ?? []).map((link: { queryId: string }) => link.queryId)
      ].filter((queryId): queryId is string => typeof queryId === "string"))].sort(),
      source: candidateSource(card),
      capturedAt: card.capturedAt.toISOString(),
      autoDecision,
      manualDecision: reviewed,
      effectiveDecision: reviewed
        ? { included: reviewed.included, decisionSource: "manual", comparisonConfidence: "high", reasons: [reviewed.reason] }
        : {
          included: autoDecision.included,
          decisionSource: "automatic",
          comparisonConfidence: autoDecision.comparisonConfidence,
          reasons: autoDecision.reasons
        },
      ...(includeRawData ? { rawData: safeRawData(card.rawData) } : {})
    };
  });
  return NextResponse.json({ ok: true, comparables });
}

type ReviewableComparable = {
  id: string;
  itemId: string;
  queryId: string | null;
  mlItemId: string | null;
  mlProductId: string | null;
  permalink: string;
  title: string;
  price: number | null;
  included: boolean | null;
  inclusionReasons: string | null;
  exclusionReasons: string | null;
  comparisonConfidence: string | null;
  reviewedByEmail: string | null;
  reviewedAt: Date | null;
  rawData: string | null;
  capturedAt: Date;
};

function priorDecision(card: ReviewableComparable) {
  return {
    included: card.included,
    comparisonConfidence: card.comparisonConfidence,
    reason: manualReason(card),
    reviewedByEmail: card.reviewedByEmail,
    reviewedAt: card.reviewedAt?.toISOString() ?? null
  };
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadScopedItem(id);
  if (loaded.error) return loaded.error;
  const body = await parsePatchBody(request);
  if (!body) return jsonError("Envie comparableId, included booleano e motivo significativo em pt-BR.", 400);
  const user = loaded.user!;
  const item = loaded.item!;
  if (item.batch.status !== "review") {
    return jsonError("A revisão de comparáveis só pode mudar enquanto o estudo estiver em revisão.", 409);
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const reviewableBatch = await tx.sourcingBatch.findFirst({
        where: {
          id: item.batch.id,
          projectId: item.batch.projectId,
          userId: item.batch.userId,
          studyType: "catalog_opportunity",
          status: "review"
        },
        select: { id: true }
      });
      if (!reviewableBatch) return { state: "study_changed" as const };
      const current = await tx.sourcingComparable.findFirst({
        where: { id: body.comparableId, itemId: item.id }
      }) as ReviewableComparable | null;
      if (!current) return { state: "not_found" as const };
      const currentReason = manualReason(current);
      if (current.reviewedAt && current.reviewedByEmail === user.email &&
        current.included === body.included && current.comparisonConfidence === "high" &&
        current.inclusionReasons === (body.included ? body.reason : null) &&
        current.exclusionReasons === (body.included ? null : body.reason) && currentReason === body.reason) {
        return { state: "idempotent" as const, reviewedAt: current.reviewedAt };
      }

      const reviewedAt = new Date();
      const updated = await tx.sourcingComparable.updateMany({
        where: {
          id: current.id,
          itemId: item.id,
          included: current.included,
          inclusionReasons: current.inclusionReasons,
          exclusionReasons: current.exclusionReasons,
          comparisonConfidence: current.comparisonConfidence,
          reviewedByEmail: current.reviewedByEmail,
          reviewedAt: current.reviewedAt
        },
        data: {
          included: body.included,
          inclusionReasons: body.included ? body.reason : null,
          exclusionReasons: body.included ? null : body.reason,
          comparisonConfidence: "high",
          reviewedByEmail: user.email,
          reviewedAt
        }
      });
      if (updated.count !== 1) return { state: "conflict" as const };

      const rawPayload = JSON.stringify({
        evidenceType: "manual_comparable_review",
        candidateIdentity: {
          id: current.id,
          queryId: current.queryId,
          mlItemId: current.mlItemId,
          mlProductId: current.mlProductId,
          permalink: current.permalink,
          title: current.title,
          price: current.price,
          source: candidateSource(current),
          capturedAt: current.capturedAt.toISOString(),
          rawData: current.rawData
        },
        previousDecision: priorDecision(current),
        newDecision: {
          included: body.included,
          comparisonConfidence: "high",
          reason: body.reason,
          reviewedByUserId: user.id,
          reviewedByEmail: user.email,
          reviewedAt: reviewedAt.toISOString()
        }
      });
      const evidenceKey = `comparable-review:${current.id}`;
      const contentHash = createHash("sha256").update(rawPayload).digest("hex");
      await tx.sourcingEvidence.upsert({
        where: {
          batchId_evidenceKey_contentHash: {
            batchId: item.batchId,
            evidenceKey,
            contentHash
          }
        },
        create: {
          batchId: item.batchId,
          itemId: item.id,
          queryId: current.queryId,
          source: "human_decision",
          evidenceKey,
          rawPayload,
          contentHash,
          capturedAt: reviewedAt,
          staleAt: null
        },
        update: {}
      });
      return { state: "reviewed" as const, reviewedAt };
    }, { isolationLevel: "Serializable" });

    if (result.state === "study_changed") return jsonError("O estudo mudou ou já foi concluído; recarregue antes de revisar.", 409);
    if (result.state === "not_found") return jsonError("Comparavel nao encontrado neste item.", 404);
    if (result.state === "conflict") return jsonError("A revisao mudou durante a atualizacao; recarregue os comparaveis.", 409);
    return NextResponse.json({
      ok: true,
      idempotent: result.state === "idempotent",
      comparable: {
        id: body.comparableId,
        included: body.included,
        reason: body.reason,
        reviewedByEmail: user.email,
        reviewedAt: result.reviewedAt.toISOString()
      }
    });
  } catch {
    return jsonError("Falha ao registrar a revisao do comparavel.", 500);
  }
}
