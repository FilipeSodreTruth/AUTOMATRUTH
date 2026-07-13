#!/usr/bin/env tsx
// Descongela um projeto: apaga os slots de imagem presos em status "generating"
// (o robo/worker morreu no meio e o status ficou travado -> a tela mostra
// "Gerando fotos..." pra sempre). NAO mexe em imagem aprovada / pending_review /
// rejeitada. O slot volta a "faltar" e pode ser regenerado normalmente.
//
// SEMPRE rode primeiro SEM --apply (so conta/lista, nao altera nada):
//   $env:DATABASE_URL="...(copie do env do EasyPanel)..."
//   npx tsx scripts/unfreeze-project-images.ts --project "Eli Limpa"
// Para aplicar de verdade:
//   npx tsx scripts/unfreeze-project-images.ts --project "Eli Limpa" --apply
//
// Opcoes:
//   --project <id ou nome>   projeto alvo (obrigatorio)
//   --apply                  aplica de verdade (sem isso e dry-run, so conta)
//   --min-minutes <n>        idade minima em "generating" p/ considerar travado (default 10)

import { prisma } from "../lib/prisma";

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

async function resolveProject(idOrName: string) {
  const byId = await prisma.project.findUnique({ where: { id: idOrName } });
  if (byId) return byId;
  return prisma.project.findFirst({ where: { name: idOrName } });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const apply = Boolean(args.apply);
  const projectArg = args.project ? String(args.project) : "";
  const minMinutes = args["min-minutes"] ? Number(args["min-minutes"]) : 10;

  if (!projectArg) {
    console.error('Informe o projeto: --project "<id ou nome>"');
    process.exitCode = 1;
    return;
  }

  const project = await resolveProject(projectArg);
  if (!project) {
    console.error(`Projeto nao encontrado: "${projectArg}"`);
    process.exitCode = 1;
    return;
  }

  const cutoff = new Date(Date.now() - minMinutes * 60 * 1000);
  const where = {
    status: "generating",
    updatedAt: { lt: cutoff },
    productReview: { projectId: project.id },
  };

  const stuck = await prisma.productImage.findMany({
    where,
    select: {
      slot: true,
      updatedAt: true,
      productReview: { select: { originalName: true } },
    },
    orderBy: { updatedAt: "asc" },
  });

  console.log(`Projeto: ${project.name} (${project.id})`);
  console.log(`Imagens presas em "generating" ha mais de ${minMinutes} min: ${stuck.length}`);

  const byProduct = new Map<string, number>();
  for (const s of stuck) {
    const name = s.productReview?.originalName ?? "(sem nome)";
    byProduct.set(name, (byProduct.get(name) ?? 0) + 1);
  }
  for (const [name, n] of [...byProduct].sort((a, b) => b[1] - a[1]).slice(0, 50)) {
    console.log(`  - ${name}: ${n} slot(s)`);
  }

  if (!apply) {
    console.log(`\n(DRY-RUN) Nada foi alterado. Rode com --apply para descongelar.`);
    return;
  }

  const res = await prisma.productImage.deleteMany({ where });
  console.log(`\nOK: ${res.count} slot(s) descongelado(s) (registro "generating" removido).`);
  console.log('Os produtos saem de "Gerando fotos..." e o slot volta a faltar — regenere quando quiser.');
}

main()
  .catch((e) => { console.error(`FALHOU: ${e?.message || e}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
