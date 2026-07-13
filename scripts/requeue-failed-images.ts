#!/usr/bin/env tsx
// Recoloca na fila os produtos que o worker PAUSOU por erro de BILLING da OpenAI
// ("Billing hard limit has been reached"): reconfirma (imageGenApproved=true) e
// limpa o imageGenError, pra o worker gerar de novo no proximo ciclo.
//
// So mexe nos pausados cujo erro casa com --error (default "hard limit"). NAO
// toca nos pausados por politica/licenciado (Harry Potter, Disney, etc.), que
// falhariam de novo.
//
// IMPORTANTE: resolva o hard limit na conta OpenAI (a chave do time) ANTES de
// rodar --apply, senao os produtos falham de novo pelo mesmo motivo.
//
// SEMPRE rode primeiro SEM --apply (so conta/lista, nao altera nada):
//   $env:DATABASE_URL="...(copie do env do EasyPanel)..."
//   npx tsx scripts/requeue-failed-images.ts --project "Eli Limpa"
// Para aplicar de verdade:
//   npx tsx scripts/requeue-failed-images.ts --project "Eli Limpa" --apply
//
// Opcoes:
//   --project <id ou nome>   projeto alvo (obrigatorio)
//   --apply                  aplica de verdade (sem isso e dry-run, so conta)
//   --error "<texto>"        trecho do erro a casar (default "hard limit")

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
  const errorNeedle = args.error ? String(args.error) : "hard limit";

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

  const where = {
    projectId: project.id,
    imageGenApproved: false,
    imageGenError: { contains: errorNeedle, mode: "insensitive" as const },
  };

  const affected = await prisma.productReview.findMany({
    where,
    select: { originalName: true },
    orderBy: { updatedAt: "desc" },
  });

  console.log(`Projeto: ${project.name} (${project.id})`);
  console.log(`Pausados por erro contendo "${errorNeedle}": ${affected.length}`);
  for (const p of affected.slice(0, 30)) {
    console.log(`  - ${p.originalName}`);
  }
  if (affected.length > 30) console.log(`  ... e mais ${affected.length - 30}.`);

  if (!apply) {
    console.log(`\n(DRY-RUN) Nada foi alterado. Rode com --apply para recolocar na fila.`);
    console.log(`Lembre: resolva o hard limit na conta OpenAI (a chave do time) ANTES de aplicar.`);
    return;
  }

  const res = await prisma.productReview.updateMany({
    where,
    data: { imageGenApproved: true, imageGenError: null },
  });
  console.log(`\nOK: ${res.count} produto(s) recolocado(s) na fila (imageGenApproved=true, erro limpo).`);
  console.log(`O worker vai gerar no proximo ciclo. Acompanhe os logs do worker no EasyPanel.`);
}

main()
  .catch((e) => { console.error(`FALHOU: ${e?.message || e}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
