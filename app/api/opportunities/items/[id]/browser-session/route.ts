import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { AUTH_TOKEN_VERSION, signToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import {
  opportunityPrerequisiteSelect,
  verifyOpportunityBrowserPrerequisites
} from "@/lib/opportunities/browser-prerequisites";

export const dynamic = "force-dynamic";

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
      ...opportunityPrerequisiteSelect,
      batch: { select: { id: true, projectId: true, userId: true, studyType: true, status: true } },
    }
  });
  if (!item) return jsonError("Item nao encontrado.", 404);
  if (item.batch.status === "completed") {
    return jsonError("O estudo concluido precisa ser reaberto antes de iniciar uma captura.", 409);
  }
  if (!verifyOpportunityBrowserPrerequisites(item)) {
    return jsonError("Confirme o recorte, o perfil e de 3 a 5 consultas antes da captura.", 409);
  }
  const currentItem = await prisma.$transaction((tx) => tx.sourcingItem.findFirst({
    where: {
      id,
      batch: {
        projectId: project.id,
        userId: user.id,
        studyType: "catalog_opportunity"
      }
    },
    select: {
      ...opportunityPrerequisiteSelect,
      batch: { select: { id: true, projectId: true, userId: true, studyType: true, status: true } }
    }
  }), { isolationLevel: "Serializable" });
  if (!currentItem || currentItem.batch.status === "completed") {
    return jsonError("O estudo mudou ou foi concluido; recarregue antes de iniciar a captura.", 409);
  }
  const prerequisite = verifyOpportunityBrowserPrerequisites(currentItem);
  if (!prerequisite) {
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
    batchId: currentItem.batchId,
    itemId: currentItem.id,
    flowId,
    photoEvidenceHash: prerequisite.photoEvidenceHash,
    profileConfirmationHash: prerequisite.profileConfirmationHash,
    prerequisiteHash: prerequisite.prerequisiteHash,
    exp: expiresAt
  });
  const callbackUrl = new URL(
    `/api/opportunities/items/${encodeURIComponent(currentItem.id)}/browser-capture`,
    appOrigin
  ).toString();
  const queries = prerequisite.queries.map((query, index) => ({ index, text: query.queryText }));
  const state = {
    token,
    flowId,
    itemId: currentItem.id,
    batchId: currentItem.batchId,
    projectId: project.id,
    userId: user.id,
    callbackUrl,
    expiresAt,
    photoEvidenceHash: prerequisite.photoEvidenceHash,
    profileConfirmationHash: prerequisite.profileConfirmationHash,
    prerequisiteHash: prerequisite.prerequisiteHash,
    queries
  };
  const search = searchUrl(queries[0].text);
  search.hash = `tmOpportunityInit=${encodeURIComponent(JSON.stringify(state))}`;

  return NextResponse.json({ flowId, searchUrl: search.toString(), callbackUrl, queryCount: queries.length });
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
