import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { recordDeletedProducts } from "@/lib/deleted-product-log";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Limpa os produtos do PROJETO ATUAL (nao de todos!). Antes este endpoint fazia
// productReview.deleteMany() sem filtro e apagava os produtos de todos os
// projetos de todos os usuarios de uma vez - foi o que fazia "todos os produtos
// do projeto sumirem".
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto antes de resetar." }, { status: 400 });

  const result = await prisma.$transaction(async (tx) => {
    // Ledger antes do delete (ver lib/deleted-product-log).
    const alvos = await tx.productReview.findMany({ where: { projectId: project.id }, select: { id: true } });
    await recordDeletedProducts(tx, alvos.map((x) => x.id), user.email);
    const webhookLogs = await tx.webhookLog.deleteMany({ where: { projectId: project.id } });
    const products = await tx.productReview.deleteMany({ where: { projectId: project.id } });
    return { webhookLogs: webhookLogs.count, products: products.count };
  });

  await logAudit(user, {
    action: "project.reset",
    targetType: "project",
    targetId: project.id,
    targetName: project.name,
    detail: { deletedProducts: result.products, deletedWebhookLogs: result.webhookLogs }
  });

  return NextResponse.json({ ok: true, ...result });
}
