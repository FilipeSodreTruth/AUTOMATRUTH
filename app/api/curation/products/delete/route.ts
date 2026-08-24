import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { recordDeletedProducts } from "@/lib/deleted-product-log";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Apaga PRODUTOS ESPECIFICOS (1 ou varios) do PROJETO ATUAL. Diferente do /reset
// (que limpa o projeto inteiro). Escopo de seguranca: so apaga ids que pertencem
// ao projeto atual - nunca toca em produto de outro projeto/usuario (foi o bug de
// perda de dados que o /reset sem filtro causava). Auditado.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body?.ids) ? [...new Set((body.ids as unknown[]).map((x) => String(x)).filter(Boolean))] : [];
  if (!ids.length) return NextResponse.json({ ok: false, error: "Nenhum produto selecionado." }, { status: 400 });

  // So os que sao DESTE projeto (o where do delete repete o filtro por seguranca).
  const targets = await prisma.productReview.findMany({
    where: { id: { in: ids }, projectId: project.id },
    select: { id: true, originalName: true }
  });
  if (!targets.length) return NextResponse.json({ ok: true, deleted: 0 });
  const targetIds = targets.map((t) => t.id);

  const deleted = await prisma.$transaction(async (tx) => {
    // ANTES de apagar: o cascade leva AiGeneration/ProductImage e depois nao da
    // mais pra saber se o produto estava finalizado (ver lib/deleted-product-log).
    await recordDeletedProducts(tx, targetIds, user.email);
    // WebhookLog e SetNull no delete do produto - apaga junto pra nao deixar orfao.
    await tx.webhookLog.deleteMany({ where: { productReviewId: { in: targetIds } } });
    const result = await tx.productReview.deleteMany({ where: { id: { in: targetIds }, projectId: project.id } });
    return result.count;
  });

  await logAudit(user, {
    action: "product.delete",
    targetType: "project",
    targetId: project.id,
    targetName: project.name,
    detail: { deleted, names: targets.map((t) => t.originalName).slice(0, 50) }
  });

  return NextResponse.json({ ok: true, deleted });
}
