import { NextResponse } from "next/server";
import { persistedEvidenceDetail } from "@/lib/opportunities/evidence-detail";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const PRIVATE_HEADERS = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff"
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: PRIVATE_HEADERS });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; evidenceId: string }> }
) {
  const user = await getSessionUser();
  if (!user) return json({ ok: false, error: "Nao autenticado." }, 401);
  if (!isAdmin(user)) return json({ ok: false, error: "Apenas administradores podem inspecionar evidencias." }, 403);
  const project = await getCurrentProject(user);
  if (!project) return json({ ok: false, error: "Selecione um projeto." }, 400);
  const { id, evidenceId } = await context.params;
  const evidence = await prisma.sourcingEvidence.findFirst({
    where: {
      id: evidenceId,
      itemId: id,
      batch: {
        projectId: project.id,
        userId: user.id,
        studyType: "catalog_opportunity",
        items: { some: { id } }
      },
      item: {
        batch: {
          projectId: project.id,
          userId: user.id,
          studyType: "catalog_opportunity"
        }
      }
    },
    select: {
      source: true,
      url: true,
      rawPayload: true,
      capturedAt: true,
      staleAt: true,
      contentHash: true
    }
  });
  if (!evidence) return json({ ok: false, error: "Evidencia nao encontrada." }, 404);
  const detail = persistedEvidenceDetail(evidence.source, evidence.rawPayload, evidence.url);
  if (!detail.ok) {
    if (detail.code === "too_large") {
      return json({ ok: false, error: "O payload persistido excede o limite seguro para inspeção." }, 422);
    }
    if (detail.code === "unsupported") {
      return json({ ok: false, error: "Esta fonte não possui payload bruto liberado para inspeção." }, 422);
    }
    return json({ ok: false, error: "O payload persistido não pode ser inspecionado com segurança." }, 422);
  }
  return json({
    ok: true,
    evidence: {
      source: evidence.source,
      url: detail.url,
      capturedAt: evidence.capturedAt.toISOString(),
      staleAt: evidence.staleAt?.toISOString() ?? null,
      contentHash: evidence.contentHash,
      payload: detail.payload
    }
  });
}
