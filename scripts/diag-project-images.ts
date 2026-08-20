#!/usr/bin/env tsx
// Tira uma FOTO do estado de geracao de imagens de um projeto, para diagnosticar
// por que "nao gera" / "o erro volta". Mostra: fila, erros (com horario), imagens
// por status e cobrancas pagas recentes. So leitura, nao altera nada.
//
//   $env:DATABASE_URL="...(do EasyPanel)..."
//   npx tsx scripts/diag-project-images.ts --project "Eli Limpa"

import "./_prod-env";
import { prisma } from "../lib/prisma";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : undefined;
}

async function resolveProject(idOrName: string) {
  const byId = await prisma.project.findUnique({ where: { id: idOrName } });
  if (byId) return byId;
  return prisma.project.findFirst({ where: { name: idOrName } });
}

async function main() {
  const projectArg = arg("project");
  if (!projectArg) { console.error('Use: --project "<id ou nome>"'); process.exitCode = 1; return; }

  const project = await resolveProject(projectArg);
  if (!project) { console.error(`Projeto nao encontrado: "${projectArg}"`); process.exitCode = 1; return; }

  const now = new Date();
  console.log("AGORA:", now.toISOString());

  const owner = project.ownerId ? await prisma.user.findUnique({ where: { id: project.ownerId } }) : null;
  const team = owner?.teamId ? await prisma.team.findUnique({ where: { id: owner.teamId } }) : null;
  console.log(`Projeto: ${project.name} (${project.id})`);
  console.log(`Dono: ${owner?.email ?? "?"} | Time: ${team?.name ?? "(sem time)"} | Chave usada: ${team?.keyEnvVar ?? "(sem chave de time)"}`);

  const approved = await prisma.productReview.count({ where: { projectId: project.id, imageGenApproved: true } });
  const withErrCount = await prisma.productReview.count({ where: { projectId: project.id, imageGenError: { not: null } } });
  console.log(`\nNa fila do worker (imageGenApproved=true): ${approved}`);
  console.log(`Com imageGenError preenchido: ${withErrCount}`);

  const lastErrs = await prisma.productReview.findMany({
    where: { projectId: project.id, imageGenError: { not: null } },
    select: { originalName: true, imageGenError: true, imageGenApproved: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
    take: 8,
  });
  console.log(`\nUltimos erros (horario = quando o worker gravou):`);
  for (const p of lastErrs) {
    console.log(`  - ${p.updatedAt.toISOString()} | naFila=${p.imageGenApproved} | ${p.originalName}`);
    console.log(`      ${(p.imageGenError || "").slice(0, 140)}`);
  }

  const byStatus = await prisma.productImage.groupBy({
    by: ["status"],
    where: { productReview: { projectId: project.id } },
    _count: { _all: true },
    _max: { updatedAt: true },
  });
  console.log(`\nImagens (ProductImage) por status:`);
  for (const g of byStatus) {
    console.log(`  - ${g.status}: ${g._count._all} | mais recente: ${g._max.updatedAt?.toISOString() ?? "-"}`);
  }

  const since6h = new Date(now.getTime() - 6 * 3600 * 1000);
  const paid6h = await prisma.paidImageLog.count({ where: { projectId: project.id, createdAt: { gte: since6h } } });
  const lastPaid = await prisma.paidImageLog.findFirst({
    where: { projectId: project.id },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  console.log(`\nImagens PAGAS geradas com sucesso nas ultimas 6h: ${paid6h}`);
  console.log(`Ultima imagem paga com sucesso: ${lastPaid?.createdAt?.toISOString() ?? "NUNCA"}`);

  console.log(`\n--- Leitura rapida ---`);
  console.log(`- Se "paga nas ultimas 6h" > 0: o worker ESTA gerando (billing OK) -> o erro e de produtos especificos.`);
  console.log(`- Se = 0 e os erros acima tem horario RECENTE (perto de AGORA): o worker roda mas TUDO bate billing -> a chave do worker ainda esta bloqueada.`);
  console.log(`- Se os erros sao ANTIGOS e "na fila" > 0: o worker esta PARADO (nao reprocessou) -> religar o servico do worker.`);
}

main()
  .catch((e) => { console.error(`FALHOU: ${e?.message || e}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
