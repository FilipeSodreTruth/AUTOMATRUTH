import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import {
  ProfileValidationError,
  buildCatalogProfile,
  mergeProfile,
  suggestPhotoFeatures,
  validateConfirmedProfile
} from "@/lib/opportunities/profile";
import { planResearchQueries } from "@/lib/opportunities/query-planner";
import { invalidateOpportunityDependents } from "@/lib/opportunities/invalidate-dependent-state";
import { getSessionUser, isAdmin } from "@/lib/session";
import { downloadPrivateObject, OPPORTUNITY_STORAGE_BUCKET } from "@/lib/supabase-storage";

export const dynamic = "force-dynamic";

const JSON_MAX_BYTES = 65_536;
const PHOTO_MAX_BYTES = 12_582_912;
const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CONTENT_HASH_PATTERN = /^[a-f0-9]{64}$/;

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function immutablePrivatePath(projectId: string, batchId: string, itemId: string, contentHash: string): string {
  return `opportunities/${projectId}/${batchId}/items/${itemId}/evidence/${contentHash}.png`;
}

function exactKeys(value: Record<string, unknown>, expected: string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.length && keys.every((key) => expected.includes(key));
}

async function parseBody(request: Request): Promise<Record<string, unknown> | null> {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return null;
  const rawLength = request.headers.get("content-length");
  if (rawLength !== null) {
    const length = Number(rawLength);
    if (!Number.isSafeInteger(length) || length < 0 || length > JSON_MAX_BYTES) return null;
  }
  const text = await request.text().catch(() => "");
  if (!text || new TextEncoder().encode(text).byteLength > JSON_MAX_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

async function loadScopedItem(itemId: string) {
  const user = await getSessionUser();
  if (!user) return { error: jsonError("Nao autenticado.", 401) };
  if (!isAdmin(user)) return { error: jsonError("Apenas administradores podem revisar perfis.", 403) };
  const project = await getCurrentProject(user);
  if (!project) return { error: jsonError("Selecione um projeto.", 400) };
  const item = await prisma.sourcingItem.findFirst({
    where: {
      id: itemId,
      batch: { projectId: project.id, userId: user.id, studyType: "catalog_opportunity" }
    },
    include: { batch: true }
  });
  if (!item) return { error: jsonError("Item nao encontrado.", 404) };
  return { item, project, user };
}

function isPng(bytes: Uint8Array): boolean {
  return bytes.length > PNG_MAGIC.length && PNG_MAGIC.every((value, index) => bytes[index] === value);
}

function sameQueries(
  current: Array<{ queryText: string; purpose: string }>,
  planned: Array<{ text: string; purpose: string }>
): boolean {
  const currentIdentity = current.map((query) => `${query.queryText}\0${query.purpose}`).sort();
  const plannedIdentity = planned.map((query) => `${query.text}\0${query.purpose}`).sort();
  return currentIdentity.length === plannedIdentity.length &&
    currentIdentity.every((identity, index) => identity === plannedIdentity[index]);
}

async function mutableBatchStatus(input: { batchId: string; projectId: string; userId: string }) {
  return prisma.sourcingBatch.findFirst({
    where: {
      id: input.batchId,
      projectId: input.projectId,
      userId: input.userId,
      studyType: "catalog_opportunity"
    },
    select: { id: true, status: true }
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadScopedItem(id);
  if (loaded.error) return loaded.error;
  const item = loaded.item!;
  const project = loaded.project!;
  const user = loaded.user!;
  if (item.batch.status === "completed") {
    return jsonError("O estudo concluido precisa ser reaberto antes de alterar o perfil.", 409);
  }
  const body = await parseBody(request);
  if (!body || (body.action !== "suggest" && body.action !== "confirm")) {
    return jsonError("Envie uma acao de perfil valida em JSON.", 400);
  }
  const baseProfile = buildCatalogProfile(item);

  if (body.action === "suggest") {
    if (!exactKeys(body, ["action"])) return jsonError("A sugestao contem campos desconhecidos.", 400);
    if (item.photoStatus !== "confirmed") return jsonError("Confirme o recorte antes da sugestao visual.", 409);
    if (!item.currentPhotoEvidenceHash || !CONTENT_HASH_PATTERN.test(item.currentPhotoEvidenceHash)) {
      return jsonError("Reconforme o recorte para definir a evidencia visual atual.", 409);
    }
    const preflight = await mutableBatchStatus({ batchId: item.batchId, projectId: project.id, userId: user.id });
    if (!preflight || preflight.status === "completed") {
      return jsonError("O estudo mudou ou foi concluido; reabra-o antes de sugerir observacoes.", 409);
    }
    const evidence = await prisma.sourcingEvidence.findFirst({
      where: {
        batchId: item.batchId,
        itemId: item.id,
        source: "catalog",
        evidenceKey: `catalog-photo:${item.id}`,
        contentHash: item.currentPhotoEvidenceHash
      },
      select: { contentHash: true, visualUrl: true }
    });
    if (!evidence) return jsonError("O recorte confirmado nao possui evidencia imutavel.", 409);
    if (evidence.contentHash !== item.currentPhotoEvidenceHash || !CONTENT_HASH_PATTERN.test(evidence.contentHash)) {
      return jsonError("A evidencia imutavel do recorte possui hash invalido.", 409);
    }
    try {
      const downloaded = await downloadPrivateObject(
        OPPORTUNITY_STORAGE_BUCKET,
        immutablePrivatePath(project.id, item.batchId, item.id, evidence.contentHash),
        PHOTO_MAX_BYTES
      );
      if (downloaded.contentType.split(";")[0].trim() !== "image/png" || !isPng(downloaded.bytes)) {
        return jsonError("A evidencia privada da foto e invalida.", 502);
      }
      const beforeProvider = await mutableBatchStatus({ batchId: item.batchId, projectId: project.id, userId: user.id });
      if (!beforeProvider || beforeProvider.status === "completed") {
        return jsonError("O estudo foi concluido durante a leitura do recorte; reabra-o antes de sugerir observacoes.", 409);
      }
      const dataUrl = `data:image/png;base64,${Buffer.from(downloaded.bytes).toString("base64")}`;
      const suggestions = await suggestPhotoFeatures(baseProfile, dataUrl);
      const afterProvider = await mutableBatchStatus({ batchId: item.batchId, projectId: project.id, userId: user.id });
      if (!afterProvider || afterProvider.status === "completed") {
        return jsonError("O estudo foi concluido durante a sugestao; o resultado foi descartado.", 409);
      }
      return NextResponse.json({
        ok: true,
        profile: mergeProfile(baseProfile, suggestions),
        suggestions,
        photoEvidenceHash: evidence.contentHash
      });
    } catch (error) {
      if (error instanceof ProfileValidationError) {
        return jsonError("O provedor visual retornou uma sugestao insegura ou invalida.", 502);
      }
      return jsonError("Falha ao analisar o recorte privado.", 502);
    }
  }

  if (Object.keys(body).some((key) => !["action", "profile", "photoEvidenceHash"].includes(key)) || !("profile" in body)) {
    return jsonError("A confirmacao contem campos desconhecidos.", 400);
  }
  let profile;
  try {
    profile = validateConfirmedProfile(baseProfile, body.profile);
  } catch (error) {
    if (error instanceof ProfileValidationError) return jsonError(error.message, 400);
    return jsonError("Perfil confirmado invalido.", 400);
  }
  const queries = planResearchQueries(profile);
  if (queries.length < 3 || queries.length > 5) {
    return jsonError("O perfil nao produz um plano de pesquisa valido.", 400);
  }
  const profileJson = JSON.stringify(profile);
  const reviewer = { id: user.id, email: user.email };
  const hasPhotoObservations = profile.features.some((feature) => feature.source === "photo_observation");
  const requestedPhotoHash = body.photoEvidenceHash;
  if (hasPhotoObservations) {
    if (!exactKeys(body, ["action", "profile", "photoEvidenceHash"]) ||
      typeof requestedPhotoHash !== "string" || !CONTENT_HASH_PATTERN.test(requestedPhotoHash)) {
      return jsonError("Informe o hash valido da evidencia usada na sugestao.", 400);
    }
  } else if (!exactKeys(body, ["action", "profile"])) {
    return jsonError("A confirmacao sem observacao visual nao aceita hash de foto.", 400);
  }
  const evidenceKey = `profile-confirmation:${item.id}`;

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
      const currentItem = await tx.sourcingItem.findUnique({
        where: { id: item.id },
        select: {
          id: true,
          batchId: true,
          profileJson: true,
          photoStatus: true,
          currentPhotoEvidenceHash: true
        }
      });
      if (!currentItem || currentItem.batchId !== item.batchId) return { state: "conflict" as const };

      const photoEvidence = hasPhotoObservations
        ? await tx.sourcingEvidence.findFirst({
          where: {
            batchId: currentItem.batchId,
            itemId: currentItem.id,
            source: "catalog",
            evidenceKey: `catalog-photo:${currentItem.id}`,
            contentHash: currentItem.currentPhotoEvidenceHash ?? ""
          },
          select: { contentHash: true, visualUrl: true }
        })
        : null;
      if (hasPhotoObservations && (
        currentItem.photoStatus !== "confirmed" ||
        !currentItem.currentPhotoEvidenceHash ||
        currentItem.currentPhotoEvidenceHash !== requestedPhotoHash ||
        !photoEvidence ||
        !CONTENT_HASH_PATTERN.test(photoEvidence.contentHash) ||
        photoEvidence.contentHash !== currentItem.currentPhotoEvidenceHash
      )) {
        return { state: "photo_conflict" as const };
      }

      const photoEvidenceHash = photoEvidence?.contentHash ?? null;
      const contentHash = createHash("sha256").update(JSON.stringify({
        profile,
        queries,
        reviewer,
        photoEvidenceHash
      })).digest("hex");
      const existing = await tx.sourcingEvidence.findUnique({
        where: {
          batchId_evidenceKey_contentHash: { batchId: item.batchId, evidenceKey, contentHash }
        },
        select: { id: true }
      });
      if (existing) {
        const currentQueries = await tx.sourcingResearchQuery.findMany({
          where: { itemId: currentItem.id },
          select: { queryText: true, purpose: true }
        });
        return currentItem.profileJson === profileJson && sameQueries(currentQueries, queries)
          ? { state: "idempotent" as const }
          : { state: "conflict" as const };
      }

      const confirmedAt = new Date();
      const invalidated = await invalidateOpportunityDependents(tx, {
        itemId: item.id,
        batchId: item.batchId,
        data: { profileJson, categoryId: null, categoryStatus: null },
        at: confirmedAt
      });
      if (!invalidated) return { state: "conflict" as const };
      await tx.sourcingResearchQuery.createMany({
        data: queries.map((query) => ({
          itemId: item.id,
          queryText: query.text,
          purpose: query.purpose,
          status: "pending"
        }))
      });
      const rawPayload = JSON.stringify({
        profile,
        queries,
        reviewedByUserId: user.id,
        reviewedByEmail: user.email,
        reviewedAt: confirmedAt.toISOString(),
        profileContentHash: contentHash,
        photoEvidenceHash
      });
      await tx.sourcingEvidence.upsert({
        where: {
          batchId_evidenceKey_contentHash: { batchId: item.batchId, evidenceKey, contentHash }
        },
        update: {},
        create: {
          batchId: item.batchId,
          itemId: item.id,
          source: profile.features.some((feature) => feature.source === "photo_observation")
            ? "photo_observation"
            : "catalog",
          evidenceKey,
          visualUrl: photoEvidence?.visualUrl ?? null,
          rawPayload,
          contentHash,
          capturedAt: confirmedAt
        }
      });
      return { state: "confirmed" as const };
    }, { isolationLevel: "Serializable" });
    if (result.state === "completed") {
      return jsonError("O estudo foi concluido durante a confirmacao; reabra-o antes de alterar o perfil.", 409);
    }
    if (result.state === "conflict") {
      return jsonError("Este snapshot e historico e nao corresponde ao perfil atual.", 409);
    }
    if (result.state === "photo_conflict") {
      return jsonError("A evidencia fotografica mudou; gere uma nova sugestao antes de confirmar.", 409);
    }
    return NextResponse.json({ ok: true, profile, queries, idempotent: result.state === "idempotent" });
  } catch {
    return jsonError("Falha ao confirmar o perfil e as consultas.", 500);
  }
}
