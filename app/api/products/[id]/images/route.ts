import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { maybeConsumeCredit } from "@/lib/client-consume";

export const dynamic = "force-dynamic";

const VALID_STATUS = new Set(["approved", "rejected", "pending_review"]);

// Garante sessao valida e acesso ao projeto do produto.
async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: { id: true, projectId: true } });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product, user };
}

// Lista as imagens geradas do produto (para refresh apos uma acao).
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const images = await prisma.productImage.findMany({ where: { productReviewId: id }, orderBy: { slot: "asc" } });
  return NextResponse.json({ ok: true, images });
}

// Aprova/rejeita uma imagem (slot). Rejeitar faz o robo refazer na proxima rodada.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;

  const gate = await gateProjectMutation(access.product?.projectId);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const slot = String(body?.slot || "");
  const status = String(body?.status || "");
  // Motivo da rejeicao (opcional): vira mini-prompt de correcao na regeracao.
  const reason = String(body?.reason || "").trim().slice(0, 600);
  if (!slot || !VALID_STATUS.has(status)) {
    return NextResponse.json({ ok: false, error: "Informe slot e status (approved | rejected | pending_review)." }, { status: 400 });
  }

  const existing = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: id, slot } }
  });
  if (!existing) return NextResponse.json({ ok: false, error: "Imagem nao encontrada." }, { status: 404 });

  // Ao rejeitar, guarda o motivo; em outros status, limpa.
  const rejectionReason = status === "rejected" ? (reason || null) : null;
  // Aprovando: registra QUEM e QUANDO (o updatedAt nao serve — qualquer alteracao
  // posterior na linha move a data). Saindo de aprovado, limpa: o carimbo tem que
  // valer so enquanto a foto esta aprovada.
  const aprovacao =
    status === "approved"
      ? { approvedByEmail: access.user?.email ?? null, approvedAt: new Date() }
      : { approvedByEmail: null, approvedAt: null };
  const updated = await prisma.productImage.update({
    where: { id: existing.id },
    data: { status, rejectionReason, ...aprovacao }
  });
  // Conta cliente: se esta aprovacao FINALIZOU o produto, debita 1 cadastro (idempotente).
  if (status === "approved") await maybeConsumeCredit(id, access.user?.email ?? null);
  return NextResponse.json({ ok: true, image: { id: updated.id, slot, status: updated.status } });
}
