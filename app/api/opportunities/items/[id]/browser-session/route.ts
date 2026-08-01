import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { AUTH_TOKEN_VERSION, signToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const PHOTO_HASH = /^[a-f0-9]{64}$/;
const SESSION_SECONDS = 300;

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem iniciar esta captura.", 403);
  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const { id } = await context.params;
  const item = await prisma.sourcingItem.findFirst({
    where: {
      id,
      batch: { projectId: project.id, userId: user.id, studyType: "catalog_opportunity" }
    },
    select: {
      id: true,
      batchId: true,
      photoStatus: true,
      currentPhotoEvidenceHash: true,
      profileJson: true,
      batch: { select: { id: true, projectId: true, userId: true, studyType: true } },
      researchQueries: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, queryText: true, purpose: true, createdAt: true }
      },
      evidences: {
        where: { OR: [{ source: "catalog" }, { evidenceKey: { startsWith: "profile-confirmation:" } }] },
        orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
        select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true }
      }
    }
  });
  if (!item) return jsonError("Item nao encontrado.", 404);
  if (!hasCurrentPrerequisites(item)) {
    return jsonError("Confirme o recorte, o perfil e de 3 a 5 consultas antes da captura.", 409);
  }

  let appOrigin: string;
  try {
    appOrigin = configuredAppOrigin();
  } catch {
    return jsonError("A origem confiavel do app nao esta configurada.", 500);
  }

  const flowId = randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const token = await signToken({
    scope: "extension_opportunity_research",
    version: AUTH_TOKEN_VERSION,
    sub: user.id,
    projectId: project.id,
    batchId: item.batchId,
    itemId: item.id,
    flowId,
    exp: expiresAt
  });
  const callbackUrl = new URL(
    `/api/opportunities/items/${encodeURIComponent(item.id)}/browser-capture`,
    appOrigin
  ).toString();
  const queries = item.researchQueries.map((query, index) => ({ index, text: query.queryText }));
  const state = {
    token,
    flowId,
    itemId: item.id,
    batchId: item.batchId,
    projectId: project.id,
    userId: user.id,
    callbackUrl,
    expiresAt,
    queries
  };
  const search = searchUrl(queries[0].text);
  search.hash = `tmOpportunityInit=${encodeURIComponent(JSON.stringify(state))}`;

  return NextResponse.json({ flowId, searchUrl: search.toString(), callbackUrl, queryCount: queries.length });
}

function hasCurrentPrerequisites(item: {
  id: string;
  photoStatus: string | null;
  currentPhotoEvidenceHash: string | null;
  profileJson: string | null;
  researchQueries: Array<{ queryText: string; purpose: string }>;
  evidences: Array<{ source: string; evidenceKey: string; contentHash: string; rawPayload: string | null }>;
}) {
  if (item.photoStatus !== "confirmed" || !item.currentPhotoEvidenceHash || !PHOTO_HASH.test(item.currentPhotoEvidenceHash)) {
    return false;
  }
  const photo = item.evidences.find((evidence) =>
    evidence.source === "catalog" && evidence.evidenceKey === `catalog-photo:${item.id}` &&
    evidence.contentHash === item.currentPhotoEvidenceHash
  );
  const confirmation = item.evidences.find((evidence) => evidence.evidenceKey === `profile-confirmation:${item.id}`);
  if (!photo || !confirmation?.rawPayload || !item.profileJson) return false;
  if (item.researchQueries.length < 3 || item.researchQueries.length > 5) return false;
  if (item.researchQueries.some((query) => !query.queryText.trim() || query.queryText.length > 200)) return false;
  try {
    const profile: unknown = JSON.parse(item.profileJson);
    const payload = JSON.parse(confirmation.rawPayload) as Record<string, unknown>;
    const currentQueries = item.researchQueries.map((query) => ({ text: query.queryText, purpose: query.purpose }));
    return JSON.stringify(payload.profile) === JSON.stringify(profile) &&
      JSON.stringify(payload.queries) === JSON.stringify(currentQueries);
  } catch {
    return false;
  }
}

function configuredAppOrigin() {
  const raw = (process.env.APP_BASE_URL || "").trim();
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash) throw new Error("invalid_app_origin");
  if (process.env.NODE_ENV === "production") {
    if (url.protocol !== "https:") throw new Error("invalid_app_origin");
  } else {
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (!local && url.protocol !== "https:") throw new Error("invalid_app_origin");
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("invalid_app_origin");
  }
  return url.origin;
}

function searchUrl(query: string) {
  return new URL(`https://lista.mercadolivre.com.br/${encodeURIComponent(query.trim()).replace(/%20/g, "-")}`);
}
