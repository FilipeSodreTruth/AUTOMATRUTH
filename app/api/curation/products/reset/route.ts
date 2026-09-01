import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { deleteProductsInBatches } from "@/lib/deleted-product-log";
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

  // Em lotes, pelo mesmo motivo da exclusao seletiva: projeto grande estourava o
  // limite de 5s da transacao do Prisma (P2028). Ver deleteProductsInBatches.
  const alvos = await prisma.productReview.findMany({ where: { projectId: project.id }, select: { id: true } });
  // WebhookLog do projeto sai de uma vez e FORA da transacao: e tabela de
  // auditoria append-only, e o projeto inteiro esta sendo limpo mesmo.
  const webhookLogs = await prisma.webhookLog.deleteMany({ where: { projectId: project.id } });
  const { deleted, error: falha } = await deleteProductsInBatches(
    prisma,
    alvos.map((x) => x.id),
    project.id,
    user.email
  );
  const result = { webhookLogs: webhookLogs.count, products: deleted };

  await logAudit(user, {
    action: "project.reset",
    targetType: "project",
    targetId: project.id,
    targetName: project.name,
    detail: { deletedProducts: result.products, deletedWebhookLogs: result.webhookLogs }
  });

  // Falha parcial nao pode virar 500 mudo: o operador precisa saber que parte foi
  // apagada, senao reclica e acha que nada funcionou.
  if (falha) {
    return NextResponse.json(
      { ok: false, ...result, error: `Apagou ${deleted} de ${alvos.length} produto(s) e parou: ${falha}` },
      { status: 500 }
    );
  }
  return NextResponse.json({ ok: true, ...result });
}
