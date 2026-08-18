// READ-ONLY: gera a linha do CSV "Baixar Bling" de um produto e mostra a
// coluna de imagens - prova do que o app entrega na planilha.
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { buildBlingCsv } from "../lib/bling-export";
import type { ExportProduct } from "../lib/erp-export-shared";

const sku = process.argv[2] || "APARADORBARCARIOLA";

async function main() {
  const p = (await prisma.productReview.findFirst({
    where: { sku },
    include: {
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true,
      images: true
    }
  })) as ExportProduct | null;
  if (!p) { console.log("produto nao encontrado"); return; }
  const csv = buildBlingCsv([p]);
  const [header, ...rows] = csv.split(/\r?\n/);
  const cols = header.split(";");
  const idx = cols.findIndex((c) => /URL Imagens Externas/i.test(c));
  console.log(`Produto: ${p.originalName} (sku ${p.sku})`);
  console.log(`Coluna ${idx + 1}: ${cols[idx]}`);
  for (const row of rows.filter(Boolean)) {
    const cells = row.split(";");
    const cell = cells[idx] ?? "";
    console.log(`\nCodigo=${cells[cols.findIndex((c) => /C[oó]digo/i.test(c))]}`);
    console.log(`URL Imagens Externas (${cell ? cell.split("|").length : 0} URL(s)):`);
    for (const u of cell.replace(/^"|"$/g, "").split("|").filter(Boolean)) console.log(`  ${u.slice(0, 110)}`);
  }
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
