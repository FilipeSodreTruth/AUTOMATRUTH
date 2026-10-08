import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { recordDeletedProducts } from "@/lib/deleted-product-log";
import { canManageCollaborators, ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { parseImageSet } from "@/lib/image-sets";

// Renomear ou arquivar/desarquivar um projeto.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const payload = await request.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof payload.name === "string" && payload.name.trim()) data.name = payload.name.trim();
  if (typeof payload.description === "string") data.description = payload.description.trim() || null;
  if (payload.archived === true) data.archivedAt = new Date();
  if (payload.archived === false) data.archivedAt = null;
  if (typeof payload.baseOnly === "boolean") data.baseOnly = payload.baseOnly;
  if (payload.requiresFullImageSet !== undefined) {
    if (!isAdmin(user)) {
      return NextResponse.json({ ok: false, error: "Somente administradores podem alterar a exigência de fotos na exportação." }, { status: 403 });
    }
    if (typeof payload.requiresFullImageSet !== "boolean") {
      return NextResponse.json({ ok: false, error: "A exigência de fotos deve ser um booleano." }, { status: 400 });
    }
    data.requiresFullImageSet = payload.requiresFullImageSet;
  }
  // Conjunto de imagens do projeto. Valor invalido e erro explicito, nunca
  // silencioso: gravar um conjunto que nao existe deixaria o projeto sem
  // nenhum slot pra gerar.
  // ensureProjectAccess (acima) libera colaborador e qualquer cliente da mesma
  // clientAccountId do dono - serve pra USAR o projeto, nao pra reconfigura-lo.
  // Trocar o conjunto de imagens e configuracao, entao exige o mesmo nivel de
  // canManageCollaborators (admin ou dono), senao um cliente muda isso via
  // fetch direto no console mesmo sem o botao aparecer pra ele.
  if (payload.imageSet !== undefined) {
    if (!canManageCollaborators(user, project)) {
      return NextResponse.json({ ok: false, error: "Sem permissao para alterar o conjunto de imagens." }, { status: 403 });
    }
    const imageSet = parseImageSet(payload.imageSet);
    if (!imageSet) {
      return NextResponse.json({ ok: false, error: "Conjunto de imagens inválido." }, { status: 400 });
    }
    data.imageSet = imageSet;
  }
  // Restaurar da lixeira (deleted: false).
  if (payload.deleted === false) data.deletedAt = null;

  const updated = await prisma.project.update({ where: { id }, data });
  if (payload.deleted === false) {
    await logAudit(user, { action: "project.untrash", targetType: "project", targetId: id, targetName: project.name });
  } else if (payload.archived === true || payload.archived === false) {
    await logAudit(user, {
      action: payload.archived ? "project.archive" : "project.restore",
      targetType: "project",
      targetId: id,
      targetName: project.name
    });
  }
  if (typeof data.requiresFullImageSet === "boolean" && data.requiresFullImageSet !== project.requiresFullImageSet) {
    await logAudit(user, {
      action: "project.photo-export-requirement",
      targetType: "project",
      targetId: id,
      targetName: project.name,
      detail: {
        requiresFullImageSetBefore: project.requiresFullImageSet,
        requiresFullImageSetAfter: data.requiresFullImageSet
      }
    });
  }
  return NextResponse.json({ ok: true, project: updated });
}

// DELETE sem ?permanent: SOFT-DELETE (lixeira). So marca deletedAt; os produtos
// NAO sao tocados e o projeto pode ser restaurado.
// DELETE ?permanent=1: exclusao DEFINITIVA (so a partir da lixeira). Apaga o
// projeto E seus produtos (cascade: candidatos, decisoes, textos, imagens).
// Logs (ImportBatch/ExportRecord/WebhookLog) ficam orfaos (SetNull). Sem volta.
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const permanent = new URL(request.url).searchParams.get("permanent") === "1";

  if (!permanent) {
    await prisma.project.update({ where: { id }, data: { deletedAt: new Date() } });
    await logAudit(user, { action: "project.trash", targetType: "project", targetId: id, targetName: project.name });
    return NextResponse.json({ ok: true, trashed: true });
  }

  // Definitiva: so permite se ja estiver na lixeira (evita pular a etapa de seguranca).
  if (!project.deletedAt) {
    return NextResponse.json({ ok: false, error: "Mova o projeto para a lixeira antes de excluir definitivamente." }, { status: 400 });
  }
  // Ledger antes do delete (ver lib/deleted-product-log). O projeto some junto,
  // entao estas linhas nao aparecem no relatorio - ficam so como trilha.
  const alvos = await prisma.productReview.findMany({ where: { projectId: id }, select: { id: true } });
  await recordDeletedProducts(prisma, alvos.map((x) => x.id), user.email);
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
