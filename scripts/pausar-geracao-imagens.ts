#!/usr/bin/env tsx
// Pausa EM MASSA a geracao de imagens: desliga imageGenApproved (true -> false) de
// TODOS os produtos confirmados (ou de um projeto). NAO apaga imagem nenhuma — so
// tira da fila, pra voce religar o worker e confirmar manualmente so o que quer testar.
//
// SEMPRE rode com --dry primeiro (so CONTA, nao altera nada):
//   DATABASE_URL="...(copie do env do EasyPanel)..." npx tsx scripts/pausar-geracao-imagens.ts --dry
// Depois, pra aplicar de verdade:
//   DATABASE_URL="..." npx tsx scripts/pausar-geracao-imagens.ts
// Limitar a um projeto:
//   DATABASE_URL="..." npx tsx scripts/pausar-geracao-imagens.ts --project <projectId>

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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dry = Boolean(args.dry);
  const projectId = args.project ? String(args.project) : null;

  const where = { imageGenApproved: true, ...(projectId ? { projectId } : {}) };

  const products = await prisma.productReview.findMany({
    where,
    select: { id: true, projectId: true },
  });

  // Conta por projeto e busca os nomes pra um relatorio legivel.
  const byProject = new Map<string, number>();
  for (const p of products) {
    const k = p.projectId ?? "(sem projeto)";
    byProject.set(k, (byProject.get(k) ?? 0) + 1);
  }
  const projects = await prisma.project.findMany({ select: { id: true, name: true } });
  const nameById = new Map(projects.map((p) => [p.id, p.name]));

  console.log(`Produtos com imageGenApproved=true${projectId ? ` no projeto ${projectId}` : " (todos os projetos)"}: ${products.length}`);
  for (const [pid, n] of [...byProject].sort((a, b) => b[1] - a[1])) {
    console.log(`  - ${nameById.get(pid) ?? pid}: ${n}`);
  }

  if (dry) {
    console.log("\n(DRY-RUN) Nada foi alterado. Rode SEM --dry para desconfirmar.");
    return;
  }

  const res = await prisma.productReview.updateMany({ where, data: { imageGenApproved: false } });
  console.log(`\nOK: ${res.count} produto(s) desconfirmado(s) (imageGenApproved=false).`);
  console.log("As imagens ja geradas continuam salvas. Religue o worker e confirme");
  console.log("manualmente so os produtos que quiser testar (botao 'Confirmar e gerar imagens').");
}

main()
  .catch((e) => { console.error(`FALHOU: ${e?.message || e}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
