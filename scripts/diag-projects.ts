import "./_prod-env";
import { prisma } from "../lib/prisma";

async function main() {
  const projects = await prisma.project.findMany({
    select: { id: true, name: true, ownerId: true },
    orderBy: { createdAt: "asc" }
  });
  const liveIds = new Set(projects.map((p) => p.id));
  console.log(`\n=== PROJETOS VIVOS (${projects.length}) ===`);
  for (const p of projects) console.log(`  ${p.id}  "${p.name}"`);

  // Todo import batch que referencia um projeto: se o projectId nao bate com
  // nenhum projeto vivo, o projeto foi APAGADO (ou ficou null por SetNull).
  const imports = await prisma.importBatch.findMany({
    select: { id: true, projectId: true, userId: true, totalRows: true, imported: true, createdAt: true },
    orderBy: { createdAt: "desc" }
  });
  console.log(`\n=== IMPORT BATCHES (${imports.length}) ===`);
  const ghostProjectIds = new Set<string>();
  let nullCount = 0;
  for (const i of imports) {
    let tag = "";
    if (i.projectId === null) { tag = "[projeto NULL = apagado/SetNull]"; nullCount++; }
    else if (!liveIds.has(i.projectId)) { tag = `[projeto ${i.projectId} NAO existe mais!]`; ghostProjectIds.add(i.projectId); }
    console.log(`  ${i.createdAt.toISOString()} proj=${i.projectId ?? "null"} linhas=${i.totalRows}->${i.imported} ${tag}`);
  }

  const exports = await prisma.exportRecord.findMany({
    select: { projectId: true, createdAt: true },
    orderBy: { createdAt: "desc" }
  });
  for (const e of exports) {
    if (e.projectId && !liveIds.has(e.projectId)) ghostProjectIds.add(e.projectId);
  }

  console.log(`\n=== RESUMO DE EXCLUSOES ===`);
  console.log(`  Imports com projectId NULL (SetNull pos-delete ou legado): ${nullCount}`);
  console.log(`  IDs de projetos que tiveram atividade mas SUMIRAM: ${ghostProjectIds.size}`);
  for (const id of ghostProjectIds) console.log(`    - ${id}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
