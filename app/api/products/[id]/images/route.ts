import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureImageAccess } from "@/lib/image-access";
import { prisma } from "@/lib/prisma";
import { ImageRevisionError, requestImageCorrection, lockFurnitureImages } from "@/lib/image-revisions";
import { maybeConsumeCredit } from "@/lib/client-consume";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { SIZE_CHART_SLOT } from "@/lib/image-roles";

import { FURNITURE_AMBIENT_SLOT, FURNITURE_BASE_SLOT, imageSetOf, readyFurnitureBase, validImageSlot } from "@/lib/image-sets";

export const dynamic = "force-dynamic";

// "discarded" = o revisor NAO quer essa foto no anuncio e NAO quer outra no lugar.
// Diferente de "rejected" (que volta pra fila do robo): as duas filas de geracao
// (/api/images/pending e pendingWorkerSlots) so refazem "rejected" e "queued", entao
// qualquer outro status ja bloqueia a regeracao sem precisar de codigo novo la.
const VALID_STATUS = new Set(["approved", "rejected", "pending_review", "discarded", "cancelled"]);

// Garante sessao valida e acesso ao projeto do produto.
// Lista as imagens geradas do produto (para refresh apos uma acao).
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureImageAccess(id);
  if (access.error) return access.error;
  const images = await prisma.productImage.findMany({ where: { productReviewId: id }, orderBy: { slot: "asc" } });
  return NextResponse.json({ ok: true, images });
}

// Aprova/rejeita/descarta uma imagem (slot). Rejeitar faz o robo refazer na proxima
// rodada; descartar tira a foto do anuncio e NAO gera outra no lugar.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureImageAccess(id);
  if (access.error) return access.error;

  const gate = await gateProjectMutation(access.product?.projectId);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const slot = String(body?.slot || "");
  const status = String(body?.status || "");
  // Motivo da rejeicao (opcional): vira mini-prompt de correcao na regeracao.
  const reason = String(body?.reason || "").trim();
  if (reason.length > 2000) return NextResponse.json({ ok: false, error: "Use até 2000 caracteres por pedido." }, { status: 400 });
  if (!slot || !VALID_STATUS.has(status)) {
    return NextResponse.json({ ok: false, error: "Informe slot e status (approved | rejected | pending_review | discarded | cancelled)." }, { status: 400 });
  }
  const setId = imageSetOf(access.product?.project);
  if (setId === "moveis" && !validImageSlot(setId, slot)) {
    return NextResponse.json({ ok: false, error: "Slot inválido para Móveis." }, { status: 400 });
  }

  const existing = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: id, slot } }
  });
  if (!existing) return NextResponse.json({ ok: false, error: "Imagem nao encontrada." }, { status: 404 });

  if (status === "cancelled") {
    if (!(REFERENCE_SLOTS as readonly string[]).includes(slot)) {
      return NextResponse.json({ ok: false, error: "Selecione uma imagem extra por referência para cancelar." }, { status: 400 });
    }
    const result = await prisma.productImage.updateMany({
      where: { id: existing.id, status: { in: ["queued", "generating", "rejected"] } },
      data: { status: "cancelled", publicUrl: null, approvedByEmail: null, approvedAt: null, rejectionReason: null }
    });
    if (!result.count) return NextResponse.json({ ok: false, error: "A geração já terminou ou foi cancelada. Atualize as imagens para continuar." }, { status: 409 });
    return NextResponse.json({ ok: true, image: { id: existing.id, slot, status: "cancelled" } });
  }
  if (status === "rejected" && slot !== "tabela-medidas") {
    try {
      const image = await requestImageCorrection({ productId: id, slot, reason, furniture: setId === "moveis",
        referenceSlot: typeof body.referenceSlot === "string" ? body.referenceSlot : undefined });
      return NextResponse.json({ ok: true, image });
    } catch (error) {
      if (error instanceof ImageRevisionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
      throw error;
    }
  }
  if (existing.status === "generating" || (existing.status === "rejected" && status === "approved")) return NextResponse.json({ ok: false, error: "Aguarde a geração atual terminar." }, { status: 409 });

  // Ao rejeitar, guarda o motivo; em outros status, limpa.
  const rejectionReason = status === "rejected"
    ? reason || (slot === SIZE_CHART_SLOT
      ? null
      : "Crie uma nova versão claramente diferente da anterior. Evite repetir o enquadramento e não use close ou zoom: varie a composição e, quando este slot permitir, escolha outra ambientação ou contexto de uso. Preserve a finalidade do slot e a fidelidade ao produto.")
    : null;
  // Aprovando: registra QUEM e QUANDO (o updatedAt nao serve — qualquer alteracao
  // posterior na linha move a data). Saindo de aprovado, limpa: o carimbo tem que
  // valer so enquanto a foto esta aprovada.
  const aprovacao =
    status === "approved"
      ? { approvedByEmail: access.user?.email ?? null, approvedAt: new Date() }
      : { approvedByEmail: null, approvedAt: null };
  const write = {
    where: { id: existing.id, status: existing.status, updatedAt: existing.updatedAt, generationId: existing.generationId },
    data: { status, rejectionReason, ...aprovacao }
  };
  const updated = setId === "moveis"
    ? await prisma.$transaction(async tx => {
      await lockFurnitureImages(tx, id);
      if (slot === FURNITURE_AMBIENT_SLOT && status === "approved") {
        const base = await tx.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: id, slot: FURNITURE_BASE_SLOT } } });
        const baseUrl = readyFurnitureBase(base ? [base] : [])?.publicUrl;
        if (!baseUrl || existing.refImageUrl !== baseUrl) return { count: 0 };
      }
      return tx.productImage.updateMany(write);
    }) : await prisma.productImage.updateMany(write);
  if (!updated.count) return NextResponse.json({ok:false,error:"A imagem ou a capa mudou. Atualize antes de continuar."},{status:409});
  // Conta cliente: se esta aprovacao FINALIZOU o produto, debita 1 cadastro (idempotente).
  if (status === "approved") await maybeConsumeCredit(id, access.user?.email ?? null);
  return NextResponse.json({ ok: true, image: { id: existing.id, slot, status } });
}
