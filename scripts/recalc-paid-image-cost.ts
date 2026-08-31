// Recalcula PaidImageLog.costUsd a partir dos tokens JA gravados, usando as tarifas
// calibradas de lib/image-cost.ts (IMAGE_TOKEN_USD_PER_M). Corrige o historico que
// foi gravado com a estimativa por imagem (que superestimava ~23%).
//
// Uso:  npx tsx scripts/recalc-paid-image-cost.ts            (dry-run, so mostra)
//       npx tsx scripts/recalc-paid-image-cost.ts --apply    (grava)
//
// Toca o banco de PRODUCAO - confira DATABASE_URL antes de rodar com --apply.
// Escreve rollback-paid-image-cost-<id>.json com os valores anteriores.
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { imageUsdFromTokens } from "../lib/image-cost";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

async function main() {
  const rows = await prisma.paidImageLog.findMany({
    select: { id: true, model: true, costUsd: true, tokensInput: true, tokensOutput: true },
  });

  const changes: { id: string; de: number; para: number }[] = [];
  let semTarifa = 0;
  for (const r of rows) {
    const real = imageUsdFromTokens(r.model, { input: r.tokensInput, output: r.tokensOutput });
    if (real == null) { semTarifa++; continue; }
    if (Math.abs(real - r.costUsd) < 1e-9) continue;
    changes.push({ id: r.id, de: r.costUsd, para: real });
  }

  const antes = rows.reduce((s, r) => s + r.costUsd, 0);
  const depois = antes + changes.reduce((s, c) => s + (c.para - c.de), 0);
  console.log(`Linhas: ${rows.length} | sem tarifa calibrada (mantidas): ${semTarifa} | a recalcular: ${changes.length}`);
  console.log(`Total US$ ${antes.toFixed(2)} -> US$ ${depois.toFixed(2)} (${(((depois - antes) / antes) * 100).toFixed(1)}%)`);
  console.log(`Media por imagem US$ ${(antes / rows.length).toFixed(4)} -> US$ ${(depois / rows.length).toFixed(4)}`);

  if (!apply) { console.log("\nDRY-RUN. Rode com --apply para gravar."); await prisma.$disconnect(); return; }

  const file = `rollback-paid-image-cost-${rows[0]?.id ?? "vazio"}.json`;
  writeFileSync(file, JSON.stringify(changes, null, 2));
  console.log(`\nRollback salvo em ${file}`);

  let n = 0;
  for (const c of changes) {
    await prisma.paidImageLog.update({ where: { id: c.id }, data: { costUsd: c.para } });
    if (++n % 500 === 0) console.log(`  ${n}/${changes.length}`);
  }
  console.log(`Pronto: ${n} linhas atualizadas.`);
  await prisma.$disconnect();
}

main();
