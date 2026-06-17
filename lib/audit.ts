import { prisma } from "@/lib/prisma";
import { SessionUser } from "@/lib/session";
import { toJsonString } from "@/lib/json";

type AuditInput = {
  action: string; // ex.: "project.delete"
  targetType: string; // ex.: "project"
  targetId?: string | null;
  targetName?: string | null;
  detail?: unknown;
};

// Grava uma linha na trilha de auditoria. Nunca lanca: auditoria nao pode
// derrubar a acao principal (se o log falhar, a operacao ja aconteceu).
export async function logAudit(actor: SessionUser | null, input: AuditInput) {
  try {
    await prisma.auditLog.create({
      data: {
        action: input.action,
        actorId: actor?.id ?? null,
        actorEmail: actor?.email ?? "(desconhecido)",
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        targetName: input.targetName ?? null,
        detail: input.detail === undefined ? null : toJsonString(input.detail) || null
      }
    });
  } catch (error) {
    console.error("[audit] falha ao gravar log", input.action, error);
  }
}
