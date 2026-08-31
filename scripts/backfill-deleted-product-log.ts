// Backfill APROXIMADO do DeletedProductLog para produtos que ja foram apagados
// ANTES do ledger existir. Unica pista que sobrou: PaidImageLog (append-only, sem
// FK) — se um productReviewId aparece la e nao existe mais em ProductReview, o
// produto foi apagado depois de ter recebido foto paga.
//
// LIMITES (por isso as linhas ficam com source "estimado-paidimagelog"):
//   - so cobre de 08/07/2026 pra frente (inicio do PaidImageLog);
//   - "teve os 2 cards pagos gerados" NAO e a mesma coisa que "finalizado"
//     (texto aprovado + 4 fotos APROVADAS) — isto SUPERESTIMA;
//   - nao da pra saber QUEM APROVOU o texto; usamos PaidImageLog.userEmail, que e o
//     DONO DO PROJETO no momento da geracao. Quase sempre e a mesma pessoa, mas nao
//     e garantido — por isso tambem entra como estimativa.
//
// Uso:  npx tsx scripts/backfill-deleted-product-log.ts            (dry-run)
//       npx tsx scripts/backfill-deleted-product-log.ts --apply    (grava)
//
// Toca o banco de PRODUCAO - confira DATABASE_URL antes de rodar com --apply.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

// Slots pagos que contam como "trabalho de card feito" (1 e 4 sao do robo local).
const SLOTS_CARD = ["2-especificacoes", "3-avaliacoes"];

async function main() {
  const logs = await prisma.paidImageLog.findMany({
    where: { productReviewId: { not: null } },
    select: { productReviewId: true, productName: true, sku: true, projectId: true, projectName: true, slot: true, createdAt: true, userEmail: true },
    orderBy: { createdAt: "asc" },
  });

  type Ag = { nome: string | null; sku: string | null; projectId: string | null; projectName: string | null; email: string | null; slots: Set<string>; primeira: Date; ultima: Date };
  const porProduto = new Map<string, Ag>();
  for (const l of logs) {
    const id = l.productReviewId!;
    const a = porProduto.get(id) ?? {
      nome: l.productName, sku: l.sku, projectId: l.projectId, projectName: l.projectName,
      email: l.userEmail, slots: new Set<string>(), primeira: l.createdAt, ultima: l.createdAt,
    };
    if (!a.email && l.userEmail) a.email = l.userEmail;
    a.slots.add(l.slot);
    if (l.createdAt < a.primeira) a.primeira = l.createdAt;
    if (l.createdAt > a.ultima) a.ultima = l.createdAt;
    porProduto.set(id, a);
  }

  const ids = [...porProduto.keys()];
  const vivos = new Set(
    (await prisma.productReview.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((x) => x.id)
  );
  const jaNoLedger = new Set(
    (await prisma.deletedProductLog.findMany({ where: { productReviewId: { in: ids } }, select: { productReviewId: true } }))
      .map((x) => x.productReviewId)
  );

  const projetosVivos = new Set(
    (await prisma.project.findMany({ where: { deletedAt: null }, select: { id: true } })).map((x) => x.id)
  );

  const candidatos = ids.filter((id) => !vivos.has(id) && !jaNoLedger.has(id));
  const linhas = candidatos.map((id) => {
    const a = porProduto.get(id)!;
    // Heuristica: gerou os DOIS cards pagos = o produto chegou ao fim do fluxo.
    const wasFinalized = SLOTS_CARD.every((s) => a.slots.has(s));
    return {
      source: "estimado-paidimagelog",
      productReviewId: id,
      productName: a.nome,
      sku: a.sku,
      projectId: a.projectId,
      projectName: a.projectName,
      wasFinalized,
      finalizedAt: wasFinalized ? a.ultima : null,
      workStartedAt: a.primeira,
      importedAt: a.primeira,
      creditedEmail: a.email, // dono do projeto na epoca (ver LIMITES no topo)
      deletedByEmail: null,
      deletedAt: a.ultima,
    };
  });

  const visiveis = linhas.filter((l) => l.projectId && projetosVivos.has(l.projectId));
  console.log(`Produtos com foto paga: ${ids.length} | ainda vivos: ${vivos.size} | ja no ledger: ${jaNoLedger.size}`);
  console.log(`A inserir: ${linhas.length} (${visiveis.length} em projeto que ainda existe -> aparecem no relatorio)`);
  console.log(`Marcados como finalizados (2 cards pagos): ${linhas.filter((l) => l.wasFinalized).length}`);

  const porProj = new Map<string, { n: number; fin: number }>();
  for (const l of linhas) {
    const k = l.projectName ?? "(sem projeto)";
    const a = porProj.get(k) ?? { n: 0, fin: 0 };
    a.n++; if (l.wasFinalized) a.fin++;
    porProj.set(k, a);
  }
  console.log("\nPROJETO | apagados | dos quais 'finalizados' (estimado)");
  for (const [k, a] of [...porProj].sort((x, y) => y[1].n - x[1].n)) console.log(`${k} | ${a.n} | ${a.fin}`);

  // Linhas ja inseridas por uma rodada anterior SEM creditedEmail: so completa o
  // campo que falta. Nunca sobrescreve credito que veio de exclusao real ("delete").
  const semCredito = await prisma.deletedProductLog.findMany({
    where: { creditedEmail: null, source: "estimado-paidimagelog" },
    select: { productReviewId: true },
  });
  const aCreditar = semCredito
    .map((x) => ({ id: x.productReviewId, email: porProduto.get(x.productReviewId)?.email ?? null }))
    .filter((x): x is { id: string; email: string } => Boolean(x.email));
  console.log(`\nLinhas ja existentes sem credito: ${semCredito.length} | com dono recuperavel: ${aCreditar.length}`);

  if (!apply) { console.log("\nDRY-RUN. Rode com --apply para gravar."); await prisma.$disconnect(); return; }
  if (!linhas.length && !aCreditar.length) { console.log("\nNada a fazer."); await prisma.$disconnect(); return; }

  const r = await prisma.deletedProductLog.createMany({ data: linhas, skipDuplicates: true });
  console.log(`\nInseridas ${r.count} linhas com source "estimado-paidimagelog".`);
  for (const c of aCreditar) {
    await prisma.deletedProductLog.update({ where: { productReviewId: c.id }, data: { creditedEmail: c.email } });
  }
  console.log(`Creditadas ${aCreditar.length} linhas que estavam sem dono.`);
  console.log(`Para desfazer: DELETE FROM "DeletedProductLog" WHERE source = 'estimado-paidimagelog';`);
  await prisma.$disconnect();
}

main();
