// Re-aprova em massa as fotos de UM projeto que estao pending_review e TEM
// arquivo (publicUrl), restringindo aos produtos que ja foram exportados ao
// Bling (blingProductId) - ou seja, devolve exatamente o que o reset desfez,
// sem aprovar por engano foto que nunca passou por revisao humana.
// Dry-run por padrao; --apply executa.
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
    console.log(`Projeto "${projArg}" nao encontrado.`);
    return;
  }
  const where = {
    status: "pending_review",
    publicUrl: { not: null },
    productReview: { projectId: projeto.id, blingProductId: { not: null } }
  } as const;
  const n = await prisma.productImage.count({ where });
  console.log(`Projeto: ${projeto.name} (${apply ? "APPLY" : "DRY-RUN"})`);
  console.log(`Fotos pending_review com arquivo, de produtos ja exportados: ${n}`);
  if (!apply) {
    console.log("Dry-run: nada alterado. Rode com --apply para aprovar.");
  } else {
    const r = await prisma.productImage.updateMany({ where, data: { status: "approved" } });
    console.log(`${r.count} foto(s) aprovadas.`);
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
