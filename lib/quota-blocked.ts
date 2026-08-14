// Produtos travados por FALTA DE CREDITO na OpenAI (categoria "cota" de
// explicarImageGenError) - nao existe conceito de saldo/limite no nosso banco
// nem API oficial da OpenAI pra consultar isso, entao "sem credito" e sempre
// DERIVADO do proprio erro que o worker ja grava quando a geracao falha.
import { explicarImageGenError } from "./image-error-humano";
import { prisma } from "./prisma";

// Produtos do PROJETO pausados por falta de credito (pra banner + botao em /products).
export async function getQuotaBlockedInProject(projectId: string): Promise<{ ids: string[]; count: number }> {
  const rows = await prisma.productReview.findMany({
    where: { projectId, imageGenApproved: false, imageGenError: { not: null } },
    select: { id: true, imageGenError: true },
  });
  const ids = rows.filter((r) => explicarImageGenError(r.imageGenError)?.tipo === "cota").map((r) => r.id);
  return { ids, count: ids.length };
}

// Nome do time cuja chave OpenAI gera as imagens deste projeto (dono do projeto
// -> time dele). Null se o dono nao tem time atribuido.
export async function getProjectTeamName(ownerId: string): Promise<string | null> {
  const owner = await prisma.user.findUnique({ where: { id: ownerId }, select: { team: { select: { name: true } } } });
  return owner?.team?.name ?? null;
}

// Times (org toda) que tem AO MENOS UM produto travado por falta de credito,
// em qualquer projeto de qualquer dono daquele time (pro painel de Times em
// /settings). So roda pra admin - varredura organizacao inteira.
export async function getTeamsWithQuotaBlock(): Promise<Set<string>> {
  const rows = await prisma.productReview.findMany({
    where: { imageGenApproved: false, imageGenError: { not: null }, projectId: { not: null } },
    select: { imageGenError: true, project: { select: { owner: { select: { teamId: true } } } } },
  });
  const blocked = new Set<string>();
  for (const r of rows) {
    const teamId = r.project?.owner.teamId;
    if (teamId && explicarImageGenError(r.imageGenError)?.tipo === "cota") blocked.add(teamId);
  }
  return blocked;
}
