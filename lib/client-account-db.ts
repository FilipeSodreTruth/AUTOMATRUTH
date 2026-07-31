import { prisma } from "@/lib/prisma";
import { AccountStatus, computeAccountStatus } from "@/lib/client-credits";
// TYPE-ONLY de proposito: lib/session importa este modulo em runtime (para
// matar a sessao de conta bloqueada). Um import de valor aqui fecharia o ciclo
// - e arrastaria next/headers para o worker, que tambem usa getAccountUsage.
import type { SessionUser } from "@/lib/session";

export type ClientUsage = AccountStatus & {
  accountId: string;
  accountName: string;
  reserved: number;        // produtos ativos (projeto fora da lixeira) ainda nao consumidos
  importAvailable: number; // quanto ainda pode IMPORTAR: balance - reserved (min 0)
};

export async function getAccountUsage(accountId: string): Promise<ClientUsage | null> {
  const account = await prisma.clientAccount.findUnique({
    where: { id: accountId },
    include: { grants: true, users: { select: { id: true } } },
  });
  if (!account) return null;

  const [consumed, lastConsumption, consumedRows] = await Promise.all([
    prisma.creditConsumption.count({ where: { clientAccountId: accountId } }),
    prisma.creditConsumption.findFirst({
      where: { clientAccountId: accountId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
    prisma.creditConsumption.findMany({
      where: { clientAccountId: accountId },
      select: { productReviewId: true },
    }),
  ]);

  const status = computeAccountStatus({
    grants: account.grants,
    consumed,
    lastConsumptionAt: lastConsumption?.createdAt ?? null,
    suspendedAt: account.suspendedAt,
  });

  const ownerIds = account.users.map((u) => u.id);
  const reserved = ownerIds.length
    ? await prisma.productReview.count({
        where: {
          project: { ownerId: { in: ownerIds }, deletedAt: null },
          id: { notIn: consumedRows.map((c) => c.productReviewId) },
        },
      })
    : 0;

  return {
    ...status,
    accountId: account.id,
    accountName: account.name,
    reserved,
    importAvailable: Math.max(0, status.balance - reserved),
  };
}

export async function getUsageForUser(user: SessionUser): Promise<ClientUsage | null> {
  // Mesma regra de lib/session.isCliente, inline para nao importar valor de la.
  if (user.role !== "cliente" || !user.clientAccountId) return null;
  return getAccountUsage(user.clientAccountId);
}

// Conta cliente do DONO do projeto (null = projeto interno, sem limites).
export async function accountIdForProject(projectId: string): Promise<string | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { owner: { select: { clientAccountId: true } } },
  });
  return project?.owner?.clientAccountId ?? null;
}

// Reserva na importacao: so deixa importar enquanto (reservados + consumidos)
// couberem no contratado. Sem isso a Truth pagaria IA de produto infinalizavel.
export async function checkImportAllowance(
  projectId: string,
  rows: number
): Promise<{ allowed: true } | { allowed: false; error: string }> {
  const accountId = await accountIdForProject(projectId);
  if (!accountId) return { allowed: true };
  const usage = await getAccountUsage(accountId);
  if (!usage) return { allowed: true };
  if (usage.state !== "ativa") {
    return { allowed: false, error: "Plano encerrado. Fale com a Truth Commerce para renovar e voltar a importar." };
  }
  if (rows > usage.importAvailable) {
    return {
      allowed: false,
      error: `Sem cadastros suficientes: restam ${usage.importAvailable} disponíveis para importar (${usage.reserved} em andamento, ${usage.consumed} já usados de ${usage.totalCredits}). Adquira mais cadastros para continuar.`,
    };
  }
  return { allowed: true };
}
