import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { deleteProductsInBatches } from "@/lib/deleted-product-log";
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

  const { deleted, error: falha } = await deleteProductsInBatches(prisma, targetIds, project.id, user.email);

  await logAudit(user, {
    action: "product.delete",
    targetType: "project",
    targetId: project.id,
    targetName: project.name,
    detail: { deleted, names: targets.map((t) => t.originalName).slice(0, 50) }
  });

  // Falha parcial nao pode virar 500 mudo: o operador precisa saber que parte foi
  // apagada, senao reclica e acha que nada funcionou.
  if (falha) {
    return NextResponse.json(
      { ok: false, deleted, error: `Apagou ${deleted} de ${targetIds.length} produto(s) e parou: ${falha}` },
      { status: 500 }
    );
  }
  return NextResponse.json({ ok: true, deleted });
}
