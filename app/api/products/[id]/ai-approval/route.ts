import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { maybeConsumeCredit } from "@/lib/client-consume";
import { gateProjectMutation } from "@/lib/client-gate";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  // Conta cliente fora de "ativa": nao pode aprovar (a aprovacao debita cadastro).
  const owner = await prisma.productReview.findUnique({ where: { id }, select: { projectId: true } });
  const gate = await gateProjectMutation(owner?.projectId);
  if (gate) return gate;

  const payload = await request.json();
  const status = payload.status === "ai_approved" ? "ai_approved" : "ai_rejected";
  // Quem aprovou o texto — credita o produto finalizado a este usuario no relatorio.
  const user = await getSessionUser();
  const approval =
    status === "ai_approved"
      ? { approvedById: user?.id ?? null, approvedByEmail: user?.email ?? null, approvedAt: new Date() }
      : { approvedById: null, approvedByEmail: null, approvedAt: null };

  // O texto que esta na tela vem junto: aprovar tambem salva a ultima edicao,
  // senao a alteracao so vivia no estado do componente e sumia ao trocar de produto.
  const titleSeo = payload.titleSeo === undefined ? undefined : String(payload.titleSeo ?? "").trim();
  const descriptionHtml = payload.descriptionHtml === undefined ? undefined : String(payload.descriptionHtml ?? "").trim();

  const latest = await prisma.aiGeneration.findFirst({ where: { productReviewId: id }, orderBy: { createdAt: "desc" } });
  if (latest) {
    await prisma.aiGeneration.update({
      where: { id: latest.id },
      data: {
        status,
        ...approval,
        ...(titleSeo !== undefined ? { titleSeo } : {}),
        ...(descriptionHtml !== undefined ? { descriptionHtml } : {})
      }
    });
  } else if (titleSeo || descriptionHtml) {
    await prisma.aiGeneration.create({
      data: {
        productReviewId: id,
        titleSeo: titleSeo ?? "",
        descriptionHtml: descriptionHtml ?? "",
        status,
        ...approval
      }
    });
  }

  await prisma.productReview.update({ where: { id }, data: { status } });
  // Conta cliente: se esta aprovacao FINALIZOU o produto, debita 1 cadastro (idempotente).
  if (status === "ai_approved") await maybeConsumeCredit(id, user?.email ?? null);
  return NextResponse.json({ ok: true, status });
}
