import { prisma } from "@/lib/prisma";
import { ROBOT_ERROR_LOG_TYPE } from "@/lib/robot-error-report";
import type { RobotErrorRow } from "@/components/usage/RobotErrorsSection";

// Lê as falhas do robô (WebhookLog type=robot_error) para a aba /usage?tab=erros.
export async function loadRobotErrorRows(dias: number, limite = 200): Promise<RobotErrorRow[]> {
  const logs = await prisma.webhookLog.findMany({
    where: { type: ROBOT_ERROR_LOG_TYPE, createdAt: { gte: new Date(Date.now() - dias * 86400000) } },
    orderBy: { createdAt: "desc" },
    take: limite,
    select: { id: true, createdAt: true, status: true, statusCode: true, error: true, payload: true, projectId: true, productReviewId: true, userId: true },
  });
  const ids = (k: "projectId" | "productReviewId" | "userId") => [...new Set(logs.map((l) => l[k]).filter((v): v is string => Boolean(v)))];
  const [projetos, produtos, usuarios] = await Promise.all([
    prisma.project.findMany({ where: { id: { in: ids("projectId") } }, select: { id: true, name: true } }),
    prisma.productReview.findMany({ where: { id: { in: ids("productReviewId") } }, select: { id: true, originalName: true } }),
    prisma.user.findMany({ where: { id: { in: ids("userId") } }, select: { id: true, email: true } }),
  ]);
  const nomeProjeto = new Map(projetos.map((p) => [p.id, p.name]));
  const nomeProduto = new Map(produtos.map((p) => [p.id, p.originalName]));
  const email = new Map(usuarios.map((u) => [u.id, u.email]));
  return logs.map((l) => {
    let extra: Record<string, unknown> = {};
    try { extra = JSON.parse(l.payload || "{}"); } catch { /* payload antigo/estranho */ }
    const str = (v: unknown) => (typeof v === "string" && v ? v : null);
    return {
      id: l.id,
      createdAt: l.createdAt,
      kind: l.status,
      httpStatus: l.statusCode,
      projectName: l.projectId ? nomeProjeto.get(l.projectId) || null : null,
      productName: l.productReviewId ? nomeProduto.get(l.productReviewId) || null : null,
      operatorEmail: l.userId ? email.get(l.userId) || null : null,
      slot: str(extra.slot),
      sistema: str(extra.sistema),
      perfil: str(extra.perfil),
      codexVersao: str(extra.codexVersao),
      codexConta: str(extra.codexConta),
      modelo: str(extra.modelo),
      subreason: str(extra.subreason),
      texto: l.error || "",
    };
  });
}
