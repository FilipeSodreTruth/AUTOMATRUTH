import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Renomear ou arquivar/desarquivar um projeto.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !canAccessProject(user, project)) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const payload = await request.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof payload.name === "string" && payload.name.trim()) data.name = payload.name.trim();
  if (typeof payload.description === "string") data.description = payload.description.trim() || null;
  if (payload.archived === true) data.archivedAt = new Date();
  if (payload.archived === false) data.archivedAt = null;

  const updated = await prisma.project.update({ where: { id }, data });
  if (payload.archived === true || payload.archived === false) {
    await logAudit(user, {
      action: payload.archived ? "project.archive" : "project.restore",
      targetType: "project",
      targetId: id,
      targetName: project.name
    });
  }
  return NextResponse.json({ ok: true, project: updated });
}

// Excluir um projeto E seus produtos (cascade: candidatos, decisoes, textos IA,
// imagens, exports). Logs (ImportBatch/ExportRecord/WebhookLog) ficam orfaos
// (projectId/productReviewId viram null), nao sao apagados. Acao sem volta.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !canAccessProject(user, project)) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const removed = await prisma.productReview.deleteMany({ where: { projectId: id } });
  await prisma.project.delete({ where: { id } });
  await logAudit(user, {
    action: "project.delete",
    targetType: "project",
    targetId: id,
    targetName: project.name,
    detail: { deletedProducts: removed.count, ownerId: project.ownerId }
  });
  return NextResponse.json({ ok: true, deletedProducts: removed.count });
}
