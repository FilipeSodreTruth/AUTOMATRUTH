import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";
import { ALL_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";

export const dynamic = "force-dynamic";

// Os 4 de sempre + os 2 extras por referencia (5/6), que desde 2026-08-25 tambem
// sao gerados pelo robo local em vez da chave paga.
const VALID_SLOTS = new Set<string>([...ALL_SLOTS, ...REFERENCE_SLOTS]);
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

  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: { projectId: true } });
  if (!product || product.projectId !== payload.projectId) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
  }

  const existing = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: productId, slot } }
  });

  // Liberar a reivindicacao (ex.: a geracao falhou): apaga a linha SO se ainda
  // estiver "generating" (nunca apaga uma imagem ja gerada).
  if (body?.release) {
    if (existing && existing.status === "generating") {
      await prisma.productImage.delete({ where: { id: existing.id } });
      return NextResponse.json({ ok: true, released: true });
    }
    return NextResponse.json({ ok: true, released: false });
  }

  if (existing) {
    const fresh = Date.now() - existing.updatedAt.getTime() < STALE_MS;
    if (existing.status === "approved" || existing.status === "pending_review") {
      return NextResponse.json({ ok: true, claimed: false, reason: "ja gerada" });
    }
    if (existing.status === "generating" && fresh) {
      return NextResponse.json({ ok: true, claimed: false, reason: "em andamento por outro robo" });
    }
    // rejeitada OU generating abandonado -> re-reivindica
    await prisma.productImage.update({ where: { id: existing.id }, data: { status: "generating" } });
    return NextResponse.json({ ok: true, claimed: true });
  }

  // Slot 5/6 NUNCA nasce aqui: ele so existe quando a categoria (ou o modo
  // manual) definiu uma referencia de estilo, e e essa definicao que cria a linha
  // em "queued" com o styleReferenceUrl. Sem linha = nao ha o que gerar - criar
  // uma aqui deixaria um slot em "generating" sem referencia, que nenhum robo
  // conseguiria completar.
  if (isReferenceSlot(slot)) {
    return NextResponse.json({ ok: true, claimed: false, reason: "sem referencia de estilo definida" });
  }

  // Sem linha ainda: cria. Se outro robo criar ao mesmo tempo, a constraint
  // unica dispara P2002 e este perde a corrida (claimed: false).
  try {
    await prisma.productImage.create({ data: { productReviewId: productId, slot, status: "generating" } });
    return NextResponse.json({ ok: true, claimed: true });
  } catch (error: any) {
    if (error?.code === "P2002") return NextResponse.json({ ok: true, claimed: false, reason: "reivindicado por outro robo" });
    throw error;
  }
}
