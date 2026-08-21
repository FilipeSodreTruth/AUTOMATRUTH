// READ-ONLY: soma o custo (PaidImageLog) dos slots 5-referencia-1/6-referencia-2
// gerados num projeto especifico (busca por nome, case-insensitive/contains).
import { prisma } from "../lib/prisma";

const NOME_PROJETO = process.argv[2] || "teste fotos";

async function main() {
  const logs = await prisma.paidImageLog.findMany({
    where: {
      slot: { in: ["5-referencia-1", "6-referencia-2"] },
      projectName: { contains: NOME_PROJETO, mode: "insensitive" }
    },
    orderBy: { createdAt: "asc" },
    select: {
      projectName: true, productName: true, sku: true, slot: true,
      model: true, quality: true, costUsd: true, createdAt: true
    }
  });

  if (!logs.length) {
    console.log(`Nenhuma geração paga registrada em slots 5/6 para projetos contendo "${NOME_PROJETO}".`);
    return;
  }

  const total = logs.reduce((sum, l) => sum + l.costUsd, 0);
  console.log(`${logs.length} geração(ões) paga(s) nos slots 5/6, projeto(s) contendo "${NOME_PROJETO}":\n`);
  for (const l of logs) {
    console.log(
      `  ${l.createdAt.toISOString().slice(0, 16).replace("T", " ")}  ${l.slot.padEnd(16)} ` +
      `$${l.costUsd.toFixed(4)}  ${l.productName ?? l.sku ?? "?"}  [${l.projectName}]`
    );
  }
  console.log(`\nTotal: $${total.toFixed(4)} USD`);
}

main().finally(() => prisma.$disconnect());
