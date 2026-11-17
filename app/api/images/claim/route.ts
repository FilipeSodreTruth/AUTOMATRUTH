import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";
import { claimSlotDirect, releaseSlotDirect } from "@/lib/image-claim";
import { invalidateFurnitureHover, lockFurnitureImages } from "@/lib/image-revisions";
import { imageGenerationToken } from "@/lib/image-generation-token";
import { GENERATED_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";

import { FURNITURE_AMBIENT_SLOT, FURNITURE_BASE_SLOT, imageSetOf, readyFurnitureBase, validImageSlot } from "@/lib/image-sets";

export const dynamic = "force-dynamic";

// Os 4 de sempre + os 2 extras por referencia (5/6), que desde 2026-08-25 tambem
// sao gerados pelo robo local em vez da chave paga.
const VALID_SLOTS = new Set<string>([...GENERATED_SLOTS, ...REFERENCE_SLOTS]);
const isReferenceSlot = (slot: string) => (REFERENCE_SLOTS as readonly string[]).includes(slot);
// Quanto tempo um "generating" segura o slot antes de ser considerado abandonado
// (robo morreu no meio) e poder ser re-reivindicado.
const STALE_MS = 10 * 60 * 1000;

// O robo reivindica um slot ANTES de gerar, para dois robos no mesmo projeto nao
// gerarem a mesma imagem. Cria/atualiza a ProductImage com status "generating".
// A constraint unica (productReviewId, slot) garante atomicidade na corrida.
// Auth: token scope "robot" na query.
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const productId = String(body?.productId || "");
  const slot = String(body?.slot || "");
  if (!productId || !VALID_SLOTS.has(slot)) {
    return NextResponse.json({ ok: false, error: "Informe productId e slot valido." }, { status: 400 });
  }

  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: {
    projectId: true, imageGenApproved: true,
    project: { select: { imageSet: true, owner: { select: { clientAccountId: true } } } },
  } });
  if (!product || product.projectId !== payload.projectId) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
  }
  const setId = imageSetOf(product.project);
  if (!validImageSlot(setId, slot)) return NextResponse.json({ ok: false, error: "Slot inválido para o conjunto deste projeto." }, { status: 400 });
  if (setId === "moveis" && !body?.release && !product.imageGenApproved) {
    return NextResponse.json({ ok: true, claimed: false, reason: "geracao nao liberada" });
  }
  const existing = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: productId, slot } }
  });

  if (body?.check) {
    return NextResponse.json({ ok:true, active:Boolean(existing && existing.status === "generating" && body.claimToken === imageGenerationToken(existing)) });
  }
  if (body?.release) {
    if (!existing || existing.status !== "generating" || !body.generationId || existing.generationId !== body.generationId) return NextResponse.json({ok:true,released:false});
    const released = await releaseSlotDirect(productId, slot, body.generationId);
    return NextResponse.json({ ok:true,released,queued:released && (body.generationId.startsWith("generate:") || !existing.publicUrl) });
  }
  if (isReferenceSlot(slot) && !existing) return NextResponse.json({ok:true,claimed:false,reason:"sem referencia de estilo definida"});
  if (isReferenceSlot(slot) && body.claimTokenVersion !== 1) return NextResponse.json({ok:true,claimed:false,reason:"Atualize o robô para gerar referências com cancelamento."});
  if (body.imageEditVersion !== 2) return NextResponse.json({ok:true,claimed:false,reason:"Atualize o robô para editar imagens com histórico."});
  const claim = setId === "moveis" ? await prisma.$transaction(async tx => {
    await lockFurnitureImages(tx, productId);
    let hoverBaseUrl: string | null = null;
    if (slot === FURNITURE_AMBIENT_SLOT) {
      const base = await tx.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: productId, slot: FURNITURE_BASE_SLOT } } });
      hoverBaseUrl = readyFurnitureBase(base ? [base] : [])?.publicUrl ?? null;
      if (!hoverBaseUrl) return { claimed: false as const, reason: "aguardando foto de fundo branco" };
      const hover = await tx.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: productId, slot } } });
      if (hover && hover.refImageUrl !== hoverBaseUrl) await invalidateFurnitureHover(tx, productId);
    }
    const result = await claimSlotDirect(productId, slot, STALE_MS, true, tx);
    if (result.claimed && hoverBaseUrl) {
      await tx.productImage.updateMany({ where: { id: result.image.id, generationId: result.generationId, status: "generating" }, data: { refImageUrl: hoverBaseUrl, updatedAt: result.image.updatedAt } });
      result.image.refImageUrl = hoverBaseUrl;
    }
    return result;
  }) : await claimSlotDirect(productId, slot, STALE_MS, body.imageEditVersion === 2);
  if (!claim.claimed) return NextResponse.json({ok:true,...claim});
  const {image, ...result} = claim;
  return NextResponse.json({ok:true,...result,claimToken:imageGenerationToken(image),
    ...(setId === "moveis" && slot === FURNITURE_AMBIENT_SLOT ? {refImageUrl:image.refImageUrl} : {}),
    editImage:{correctionRequested:image.correctionRequested,slot:image.slot,publicUrl:image.publicUrl,correctionHistory:image.correctionHistory,rejectionReason:image.rejectionReason,promptUsed:image.promptUsed}});
}
