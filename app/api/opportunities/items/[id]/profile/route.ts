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
import { getSessionUser, isAdmin } from "@/lib/session";
import { downloadPrivateObject, OPPORTUNITY_STORAGE_BUCKET } from "@/lib/supabase-storage";

export const dynamic = "force-dynamic";

const JSON_MAX_BYTES = 65_536;
const PHOTO_MAX_BYTES = 12_582_912;
const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadScopedItem(id);
  if (loaded.error) return loaded.error;
  const item = loaded.item!;
  const project = loaded.project!;
  const user = loaded.user!;
  const body = await parseBody(request);
  if (!body || (body.action !== "suggest" && body.action !== "confirm")) {
    return jsonError("Envie uma acao de perfil valida em JSON.", 400);
  }
  const baseProfile = buildCatalogProfile(item);

  if (body.action === "suggest") {
    if (!exactKeys(body, ["action"])) return jsonError("A sugestao contem campos desconhecidos.", 400);
    if (item.photoStatus !== "confirmed") return jsonError("Confirme o recorte antes da sugestao visual.", 409);
    const evidence = await prisma.sourcingEvidence.findFirst({
      where: {
        batchId: item.batchId,
        itemId: item.id,
        source: "catalog",
        evidenceKey: `catalog-photo:${item.id}`
      },
      orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
      select: { contentHash: true, visualUrl: true }
    });
    if (!evidence) return jsonError("O recorte confirmado nao possui evidencia imutavel.", 409);
    try {
      const downloaded = await downloadPrivateObject(
        OPPORTUNITY_STORAGE_BUCKET,
        immutablePrivatePath(project.id, item.batchId, item.id, evidence.contentHash),
        PHOTO_MAX_BYTES
      );
      if (downloaded.contentType.split(";")[0].trim() !== "image/png" || !isPng(downloaded.bytes)) {
        return jsonError("A evidencia privada da foto e invalida.", 502);
      }
      const dataUrl = `data:image/png;base64,${Buffer.from(downloaded.bytes).toString("base64")}`;
      const suggestions = await suggestPhotoFeatures(baseProfile, dataUrl);
      return NextResponse.json({ ok: true, profile: mergeProfile(baseProfile, suggestions), suggestions });
    } catch (error) {
      if (error instanceof ProfileValidationError) {
        return jsonError("O provedor visual retornou uma sugestao insegura ou invalida.", 502);
      }
      return jsonError("Falha ao analisar o recorte privado.", 502);
    }
  }

  if (!exactKeys(body, ["action", "profile"])) return jsonError("A confirmacao contem campos desconhecidos.", 400);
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
  if (hasPhotoObservations && item.photoStatus !== "confirmed") {
    return jsonError("Confirme o recorte antes de confirmar observacoes visuais.", 409);
  }
  const photoEvidence = await prisma.sourcingEvidence.findFirst({
    where: {
      batchId: item.batchId,
      itemId: item.id,
      source: "catalog",
      evidenceKey: `catalog-photo:${item.id}`
    },
    orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
    select: { contentHash: true, visualUrl: true }
  });
  if (hasPhotoObservations && !photoEvidence) {
    return jsonError("Observacoes visuais exigem evidencia fotografica imutavel.", 409);
  }
  const contentHash = createHash("sha256").update(JSON.stringify({
    profile,
    queries,
    reviewer,
    photoEvidenceHash: photoEvidence?.contentHash ?? null
  })).digest("hex");
  const confirmedAt = new Date();
  const evidenceKey = `profile-confirmation:${item.id}`;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.sourcingEvidence.findUnique({
        where: {
          batchId_evidenceKey_contentHash: { batchId: item.batchId, evidenceKey, contentHash }
        },
        select: { id: true }
      });
      if (existing) {
        return item.profileJson === profileJson
          ? { idempotent: true, conflict: false }
          : { idempotent: false, conflict: true };
      }

      await tx.sourcingItem.update({
        where: { id: item.id },
        data: { profileJson, researchStatus: "pending", researchError: null }
      });
      await tx.sourcingResearchQuery.deleteMany({ where: { itemId: item.id } });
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
        photoEvidenceHash: photoEvidence?.contentHash ?? null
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
      return { idempotent: false, conflict: false };
    });
    if (result.conflict) {
      return jsonError("Este snapshot e historico e nao corresponde ao perfil atual.", 409);
    }
    return NextResponse.json({ ok: true, profile, queries, idempotent: result.idempotent });
  } catch {
    return jsonError("Falha ao confirmar o perfil e as consultas.", 500);
  }
}
