// Reset de export de UM projeto: limpa o "exportado pro Bling" (volta a
// "pronto para exportar") e volta fotos APROVADAS para pendente de revisao.
// - blingProductId e MANTIDO (evita duplicar produto no Bling no proximo envio)
// - fotos viram pending_review (NAO rejected - rejeitada regeraria e custaria)
// Dry-run por padrao; --apply executa.
// Uso: $env:DATABASE_URL="..."; npx tsx scripts/reset-projeto-export.ts --project "Linda Casa" [--apply]
import "./_prod-env";
import { prisma } from "../lib/prisma";

const apply = process.argv.includes("--apply");
const projArg = (() => {
  const i = process.argv.indexOf("--project");
  return i >= 0 ? process.argv[i + 1] : "Linda Casa";
})();

async function main() {
  const projeto = await prisma.project.findFirst({
    where: { name: { contains: projArg, mode: "insensitive" }, deletedAt: null },
    select: { id: true, name: true }
  });
  if (!projeto) {
    console.log(`Projeto contendo "${projArg}" nao encontrado.`);
    return;
  }
  console.log(`Projeto: ${projeto.name}  (${apply ? "APPLY" : "DRY-RUN"})\n`);

  const exportados = await prisma.productReview.count({
    where: { projectId: projeto.id, blingExportedAt: { not: null } }
  });
  const aprovadas = await prisma.productImage.count({
    where: { status: "approved", productReview: { projectId: projeto.id } }
  });
  console.log(`[1] Produtos marcados "exportado pro Bling": ${exportados}`);
  console.log(`[2] Fotos aprovadas no projeto: ${aprovadas}`);

  if (!apply) {
    console.log("\nDry-run: nada alterado. Rode com --apply para executar.");
    await prisma.$disconnect();
    return;
  }

  const r1 = await prisma.productReview.updateMany({
    where: { projectId: projeto.id, blingExportedAt: { not: null } },
    data: { blingExportedAt: null, blingExportAction: null }
  });
  const r2 = await prisma.productImage.updateMany({
    where: { status: "approved", productReview: { projectId: projeto.id } },
    data: { status: "pending_review" }
  });
  console.log(`\n[apply] ${r1.count} produto(s) voltaram a "pronto para exportar" (blingProductId mantido).`);
  console.log(`[apply] ${r2.count} foto(s) aprovadas voltaram a "pendente de revisão".`);
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
