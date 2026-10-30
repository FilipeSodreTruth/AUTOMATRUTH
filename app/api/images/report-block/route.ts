import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { explicarImageGenError } from "@/lib/image-error-humano";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// O robo avisa que a IA foi BLOQUEADA pra este produto (politica de conteudo da
// OpenAI - produto licenciado). Pausa a geracao (imageGenApproved=false) e guarda
// o motivo, pra UI sugerir "use suas proprias fotos". Auth: token scope "robot".
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const productId = String(body?.productId || "");
  const reason = String(body?.reason || "Recusado pela politica de conteudo da OpenAI (produto licenciado).").slice(0, 300);
  if (!productId) return NextResponse.json({ ok: false, error: "Informe productId." }, { status: 400 });

  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { projectId: true, plainPrintMode: true, sensitiveSceneLevel: true, blockRetryCount: true }
  });
  if (!product || product.projectId !== payload.projectId) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
  }

  // Só a reivindicação que falhou pode voltar à fila; nunca apagar imagem/histórico.
  const slot = typeof body.slot === "string" ? body.slot : "";
  const generationId = typeof body.generationId === "string" ? body.generationId : "";
  if (!slot || !generationId) return NextResponse.json({ok:false,error:"Atualize o robô para informar a geração que falhou."},{status:409});
  const released = await prisma.productImage.updateMany({
    where: { productReviewId: productId, slot, generationId, status: "generating" },
    data: { status: generationId.startsWith("generate:") ? "queued" : "rejected", generationId: null },
  });
  if (!released.count) return NextResponse.json({ok:false,error:"Esta geração já foi substituída."},{status:409});

  // PRIMEIRA recusa consecutiva: re-tenta IGUAL. O filtro e probabilistico, e
  // degradar no primeiro "nao" condenava o produto por azar (caso real
  // 2026-08-31). So a segunda recusa seguida liga o contorno. Espelha o worker.
  if (!product.blockRetryCount) {
    await prisma.productReview.update({
      where: { id: productId },
      data: { blockRetryCount: 1, imageGenError: null }
    });
    return NextResponse.json({ ok: true, retry: true, blockRetryCount: 1 });
  }

  // CONTEUDO SENSIVEL (camisola/moda intima): escada propria - cena neutra e
  // depois peca sem modelo. Espelha o worker pago (text-image-worker.ts).
  const ehSensivel = explicarImageGenError(reason)?.tipo === "sexual";
  if (ehSensivel && product.sensitiveSceneLevel < 3) {
    await prisma.productReview.update({
      where: { id: productId },
      data: { sensitiveSceneLevel: product.sensitiveSceneLevel + 1, blockRetryCount: 0, imageGenError: null }
    });
    return NextResponse.json({ ok: true, sensitiveSceneLevel: product.sensitiveSceneLevel + 1, retry: true });
  }

  // PRIMEIRO bloqueio: quase sempre e estampa de marca licenciada (Minnie,
  // Snoopy, Simpsons). Em vez de pausar sem nenhuma foto, liga o modo "sem
  // estampa" e mantem o produto na fila - o robo pega de novo no proximo poll e
  // gera a mesma peca com a area da estampa lisa. Espelha o worker pago
  // (scripts/text-image-worker.ts, ramo isSafety).
  if (!ehSensivel && !product.plainPrintMode) {
    await prisma.productReview.update({
      where: { id: productId },
      data: { plainPrintMode: true, blockRetryCount: 0, imageGenError: null }
    });
    return NextResponse.json({ ok: true, plainPrintMode: true, retry: true });
  }

  // Ja estava sem estampa e bloqueou de novo: o problema e outro, pausa e avisa.
  await prisma.productReview.update({
    where: { id: productId },
    data: { imageGenError: reason, imageGenApproved: false }
  });
  return NextResponse.json({ ok: true, plainPrintMode: true, retry: false });
}
