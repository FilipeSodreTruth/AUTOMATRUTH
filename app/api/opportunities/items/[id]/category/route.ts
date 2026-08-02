import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { invalidateOpportunityDependents } from "@/lib/opportunities/invalidate-dependent-state";
import { verifyCategoryConfirmation } from "@/lib/opportunities/category-confirmation";
import { buildCatalogProfile, validateConfirmedProfile } from "@/lib/opportunities/profile";
import { planResearchQueries } from "@/lib/opportunities/query-planner";
import { opportunityPrerequisiteHash } from "@/lib/opportunities/prerequisite-hash";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const BODY_MAX_BYTES = 1_024;
const OFFICIAL_MAX_BYTES = 131_072;
const CATEGORY_ID = /^MLB\d+$/;

type CategoryAction = { action: "confirm" | "correct"; categoryId: string };
type OfficialCategory = {
  endpoint: string;
  category: { id: string; name: string; pathFromRoot: Array<{ id: string; name: string }> };
};

function jsonError(error: string, status: number, code?: string) {
  return NextResponse.json({ ok: false, ...(code ? { code } : {}), error }, { status });
}

function cleanText(value: unknown, maximum = 200): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().replace(/\s+/g, " ");
  return cleaned && cleaned.length <= maximum && !/[\u0000-\u001f\u007f]/u.test(cleaned) ? cleaned : null;
}

async function parseBody(request: Request): Promise<CategoryAction | null> {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return null;
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0 || length > BODY_MAX_BYTES) return null;
  }
  const text = await request.text().catch(() => "");
  if (!text || new TextEncoder().encode(text).byteLength > BODY_MAX_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (Object.keys(record).length !== 2 || (record.action !== "confirm" && record.action !== "correct") ||
      typeof record.categoryId !== "string" || !CATEGORY_ID.test(record.categoryId)) return null;
    return { action: record.action, categoryId: record.categoryId };
  } catch {
    return null;
  }
}

async function readBoundedBody(response: Response): Promise<unknown | null> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0 || length > OFFICIAL_MAX_BYTES) return null;
  }
  const text = await response.text().catch(() => "");
  if (!text || new TextEncoder().encode(text).byteLength > OFFICIAL_MAX_BYTES) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function validateOfficialCategory(categoryId: string): Promise<OfficialCategory | null> {
  const endpoint = `https://api.mercadolibre.com/categories/${categoryId}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(endpoint, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal
    });
    if (!response.ok || !(response.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return null;
    const raw = await readBoundedBody(response);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    if (record.id !== categoryId) return null;
    const name = cleanText(record.name);
    if (!name) return null;
    const path = Array.isArray(record.path_from_root) ? record.path_from_root : [];
    const pathFromRoot = path.flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const candidate = entry as Record<string, unknown>;
      const id = typeof candidate.id === "string" && CATEGORY_ID.test(candidate.id) ? candidate.id : null;
      const candidateName = cleanText(candidate.name);
      return id && candidateName ? [{ id, name: candidateName }] : [];
    }).slice(0, 20);
    return { endpoint, category: { id: categoryId, name, pathFromRoot } };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function auditPayload(input: {
  type: "category_confirmation" | "category_correction";
  itemId: string;
  previousCategoryId: string | null;
  previousCategoryStatus: string | null;
  categoryId: string;
  reviewedByUserId: string;
  reviewedByEmail: string;
  reviewedAt: Date;
  officialValidationHash?: string;
}) {
  return JSON.stringify({
    evidenceType: input.type,
    itemId: input.itemId,
    previousCategoryId: input.previousCategoryId,
    previousCategoryStatus: input.previousCategoryStatus,
    categoryId: input.categoryId,
    reviewedByUserId: input.reviewedByUserId,
    reviewedByEmail: input.reviewedByEmail,
    reviewedAt: input.reviewedAt.toISOString(),
    ...(input.officialValidationHash ? { officialValidationHash: input.officialValidationHash } : {})
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem confirmar categorias.", 403);
  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);
  const body = await parseBody(request);
  if (!body) return jsonError("Envie action e categoryId no formato MLB seguido de digitos.", 400, "category_invalid");
  const { id } = await context.params;
  const item = await prisma.sourcingItem.findFirst({
    where: {
      id,
      batch: { projectId: project.id, userId: user.id, studyType: "catalog_opportunity" }
    },
    select: {
      id: true,
      batchId: true,
      categoryId: true,
      categoryStatus: true,
      sourceCode: true,
      brand: true,
      segment: true,
      garmentType: true,
      fabricLine: true,
      sizesJson: true,
      colorsJson: true,
      rawRow: true,
      profileJson: true,
      batch: { select: { id: true, projectId: true, userId: true, studyType: true, status: true } }
    }
  });
  if (!item) return jsonError("Item nao encontrado.", 404);
  if (item.batch.status === "completed") {
    return jsonError("O estudo concluido precisa ser reaberto antes de alterar a categoria.", 409, "study_completed");
  }
  if (body.action === "confirm" && item.categoryId !== body.categoryId) {
    return jsonError("Confirme somente a sugestao atual ou use a correcao validada.", 409, "category_changed");
  }
  if (body.action === "correct" && item.categoryId === body.categoryId) {
    const evidences = await prisma.sourcingEvidence.findMany({
      where: {
        batchId: item.batchId,
        itemId: item.id,
        staleAt: null,
        OR: [
          { evidenceKey: `category-correction:${item.id}` },
          { evidenceKey: `ml:category-validation:${body.categoryId}` }
        ]
      },
      orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
      select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true, staleAt: true }
    });
    const existing = verifyCategoryConfirmation({
      itemId: item.id,
      categoryId: item.categoryId,
      categoryStatus: item.categoryStatus,
      evidences
    });
    if (existing?.evidenceType === "category_correction") {
      return NextResponse.json({
        ok: true,
        idempotent: true,
        categoryId: body.categoryId,
        categoryStatus: "confirmed",
        invalidated: false
      });
    }
    return jsonError("A categoria informada ja e a sugestao atual; confirme-a.", 409, "category_unchanged");
  }

  const official = body.action === "correct" ? await validateOfficialCategory(body.categoryId) : null;
  if (body.action === "correct" && !official) {
    return jsonError("A categoria nao pôde ser validada no endpoint oficial atual.", 422, "category_unverified");
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const mutableBatch = await tx.sourcingBatch.findFirst({
        where: {
          id: item.batchId,
          projectId: project.id,
          userId: user.id,
          studyType: "catalog_opportunity"
        },
        select: { id: true, status: true }
      });
      if (!mutableBatch) return { state: "conflict" as const };
      if (mutableBatch.status === "completed") return { state: "completed" as const };
      const current = await tx.sourcingItem.findUnique({
        where: { id: item.id },
        select: {
          id: true,
          batchId: true,
          categoryId: true,
          categoryStatus: true,
          sourceCode: true,
          brand: true,
          segment: true,
          garmentType: true,
          fabricLine: true,
          sizesJson: true,
          colorsJson: true,
          rawRow: true,
          profileJson: true,
          currentPhotoEvidenceHash: true,
          researchStatus: true,
          researchPrerequisiteHash: true,
          researchQueries: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true, queryText: true, purpose: true }
          }
        }
      });
      if (!current || current.batchId !== item.batchId || current.categoryId !== item.categoryId) {
        return { state: "conflict" as const };
      }
      const reviewedAt = new Date();

      if (body.action === "confirm") {
        const proof = await tx.sourcingEvidence.findFirst({
          where: {
            batchId: item.batchId,
            itemId: item.id,
            source: "ml_official",
            evidenceKey: `ml:category:${body.categoryId}`,
            staleAt: null
          },
          orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
          select: { id: true, contentHash: true }
        });
        if (!proof) return { state: "unverified" as const };
        const profileProof = await tx.sourcingEvidence.findFirst({
          where: {
            batchId: item.batchId,
            itemId: item.id,
            evidenceKey: `profile-confirmation:${item.id}`,
            staleAt: null
          },
          orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
          select: { contentHash: true }
        });
        if (!profileProof || !current.currentPhotoEvidenceHash || current.researchQueries.length < 3 ||
          current.researchQueries.length > 5) return { state: "profile_invalid" as const };
        const rawPayload = auditPayload({
          type: "category_confirmation",
          itemId: item.id,
          previousCategoryId: current.categoryId,
          previousCategoryStatus: current.categoryStatus,
          categoryId: body.categoryId,
          reviewedByUserId: user.id,
          reviewedByEmail: user.email,
          reviewedAt,
          officialValidationHash: proof.contentHash
        });
        const contentHash = createHash("sha256").update(rawPayload).digest("hex");
        const promotedPrerequisiteHash = opportunityPrerequisiteHash({
          currentPhotoEvidenceHash: current.currentPhotoEvidenceHash,
          profileConfirmationHash: profileProof.contentHash,
          categoryConfirmationHash: contentHash,
          queries: current.researchQueries
        });
        const updated = await tx.sourcingItem.updateMany({
          where: { id: item.id, batchId: item.batchId, categoryId: body.categoryId },
          data: { categoryStatus: "confirmed", researchPrerequisiteHash: promotedPrerequisiteHash }
        });
        if (updated.count !== 1) return { state: "conflict" as const };
        await tx.sourcingEvidence.upsert({
          where: {
            batchId_evidenceKey_contentHash: {
              batchId: item.batchId,
              evidenceKey: `category-confirmation:${item.id}`,
              contentHash
            }
          },
          create: {
            batchId: item.batchId,
            itemId: item.id,
            source: "human_correction",
            evidenceKey: `category-confirmation:${item.id}`,
            rawPayload,
            contentHash,
            capturedAt: reviewedAt,
            staleAt: null
          },
          update: {}
        });
        return { state: "confirmed" as const };
      }

      const officialRawPayload = JSON.stringify({ ...official, validatedAt: reviewedAt.toISOString() });
      const officialHash = createHash("sha256").update(officialRawPayload).digest("hex");
      let plannedQueries: ReturnType<typeof planResearchQueries>;
      try {
        if (!current.profileJson) return { state: "profile_invalid" as const };
        const profile = validateConfirmedProfile(buildCatalogProfile(current), JSON.parse(current.profileJson));
        plannedQueries = planResearchQueries(profile);
      } catch {
        return { state: "profile_invalid" as const };
      }
      if (plannedQueries.length < 3 || plannedQueries.length > 5) return { state: "profile_invalid" as const };
      const invalidated = await invalidateOpportunityDependents(tx, {
        itemId: item.id,
        batchId: item.batchId,
        expected: { categoryId: current.categoryId },
        data: { categoryId: body.categoryId, categoryStatus: "confirmed" },
        preserveProfileConfirmation: true,
        staleAllOfficialEvidence: true,
        at: reviewedAt
      });
      if (!invalidated) return { state: "conflict" as const };
      await tx.sourcingResearchQuery.createMany({
        data: plannedQueries.map((query) => ({
          itemId: item.id,
          queryText: query.text,
          purpose: query.purpose,
          status: "pending"
        }))
      });
      await tx.sourcingEvidence.upsert({
        where: {
          batchId_evidenceKey_contentHash: {
            batchId: item.batchId,
            evidenceKey: `ml:category-validation:${body.categoryId}`,
            contentHash: officialHash
          }
        },
        create: {
          batchId: item.batchId,
          itemId: item.id,
          source: "ml_official_category_validation",
          evidenceKey: `ml:category-validation:${body.categoryId}`,
          url: official!.endpoint,
          rawPayload: officialRawPayload,
          contentHash: officialHash,
          capturedAt: reviewedAt,
          staleAt: null
        },
        update: {}
      });
      const rawPayload = auditPayload({
        type: "category_correction",
        itemId: item.id,
        previousCategoryId: current.categoryId,
        previousCategoryStatus: current.categoryStatus,
        categoryId: body.categoryId,
        reviewedByUserId: user.id,
        reviewedByEmail: user.email,
        reviewedAt,
        officialValidationHash: officialHash
      });
      const contentHash = createHash("sha256").update(rawPayload).digest("hex");
      await tx.sourcingEvidence.upsert({
        where: {
          batchId_evidenceKey_contentHash: {
            batchId: item.batchId,
            evidenceKey: `category-correction:${item.id}`,
            contentHash
          }
        },
        create: {
          batchId: item.batchId,
          itemId: item.id,
          source: "human_correction",
          evidenceKey: `category-correction:${item.id}`,
          rawPayload,
          contentHash,
          capturedAt: reviewedAt,
          staleAt: null
        },
        update: {}
      });
      return { state: "corrected" as const };
    }, { isolationLevel: "Serializable" });

    if (result.state === "completed") return jsonError("O estudo foi concluido durante a validacao; reabra-o antes de alterar a categoria.", 409, "study_completed");
    if (result.state === "unverified") return jsonError("A sugestao atual nao possui evidencia oficial persistida.", 409, "category_unverified");
    if (result.state === "profile_invalid") return jsonError("Confirme novamente o perfil antes de corrigir a categoria.", 409, "profile_invalid");
    if (result.state === "conflict") return jsonError("A categoria ou o estudo mudou; recarregue e tente novamente.", 409, "concurrent_change");
    return NextResponse.json({ ok: true, categoryId: body.categoryId, categoryStatus: "confirmed", invalidated: result.state === "corrected" });
  } catch (error) {
    console.error("Falha tecnica ao confirmar categoria da oportunidade.", error);
    return jsonError("Falha ao registrar a categoria.", 500);
  }
}
