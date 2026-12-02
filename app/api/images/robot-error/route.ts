import { NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";
import { ROBOT_ERROR_LOG_TYPE, parseRobotErrorBody } from "@/lib/robot-error-report";

export const dynamic = "force-dynamic";

// Teto por projeto: um robô em laço de falha não pode encher a WebhookLog
// (a maior tabela do banco). O robô já desiste de cada foto após 3 falhas.
const LIMITE_POR_HORA = 300;

// Recebe do robô (PC do operador) o motivo de cada falha, que antes só
// aparecia no terminal. Grava na WebhookLog (auditoria inbound), sem migration.
export async function POST(request: Request) {
  const url = new URL(request.url);
  const payload = await verifyToken(url.searchParams.get("token") || "");
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const dados = parseRobotErrorBody(body);
  if (!dados.texto) {
    return NextResponse.json({ ok: false, error: "Informe o erro." }, { status: 400 });
  }

  let productReviewId: string | null = null;
  if (dados.productId) {
    const product = await prisma.productReview.findUnique({ where: { id: dados.productId }, select: { projectId: true } });
    if (!product || product.projectId !== payload.projectId) {
      return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
    }
    productReviewId = dados.productId;
  }

  const recentes = await prisma.webhookLog.count({
    where: { type: ROBOT_ERROR_LOG_TYPE, projectId: payload.projectId, createdAt: { gte: new Date(Date.now() - 3600_000) } },
  });
  if (recentes >= LIMITE_POR_HORA) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  await prisma.webhookLog.create({
    data: {
      type: ROBOT_ERROR_LOG_TYPE,
      direction: "inbound",
      status: dados.kind,
      statusCode: dados.httpStatus,
      error: dados.texto,
      projectId: payload.projectId,
      productReviewId,
      userId: payload.sub || null,
      payload: JSON.stringify({
        slot: dados.slot,
        fase: dados.fase,
        code: dados.code,
        subreason: dados.subreason,
        ...dados.contexto,
      }),
    },
  });
  return NextResponse.json({ ok: true });
}
