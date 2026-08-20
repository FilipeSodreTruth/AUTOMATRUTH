import "./_prod-env";
import { prisma } from "../lib/prisma";
async function main() {
  const desde = new Date(Date.now() - 48 * 3600 * 1000);
  const ok = await prisma.paidImageLog.findMany({
    where: { createdAt: { gte: desde } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, teamName: true, model: true, slot: true, productName: true }
  });
  console.log(`[A] Sucessos pagos nas últimas 48h: ${ok.length}`);
  for (const p of ok.slice(0, 10)) console.log(`  ${p.createdAt.toISOString()}  [${p.teamName}] ${p.slot} ${p.model}  ${p.productName?.slice(0, 40)}`);
  const erros = await prisma.productReview.groupBy({
    by: ["imageGenError"],
    where: { imageGenError: { not: null }, updatedAt: { gte: desde } },
    _count: true
  });
  console.log(`\n[B] Erros de geração (48h) por tipo:`);
  for (const e of erros.sort((a, b) => b._count - a._count)) console.log(`  ${e._count}x  ${e.imageGenError?.slice(0, 90)}`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
