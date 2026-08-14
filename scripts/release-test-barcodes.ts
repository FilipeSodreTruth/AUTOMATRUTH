// scripts/release-test-barcodes.ts
//
// Liberacao pontual (pedido do Filipe, 2026-08-14): 14 codigos de
// BarcodePoolCode ficaram "assigned" em projetos de teste (8 em "teste codigo
// de barras", produto real; 6 em retirada externa com nome livre "teste" /
// "projeto teste video", sem produto/projeto real). Contraria a regra de
// design documentada no schema (assigned e permanente, sem reuso) - feito
// deliberadamente a pedido do dono, que vai apagar os projetos/produtos de
// teste em seguida. Reverte status -> "available" e limpa os campos
// assigned* (essa tabela e o proprio log - nao tem uma tabela separada pra
// "excluir do log"; limpar os campos assigned* E o equivalente a apagar o
// registro de uso, sem remover o codigo do pool).
//
// Uso:
//   npx tsx scripts/release-test-barcodes.ts --dry
//   npx tsx scripts/release-test-barcodes.ts
import { prisma } from "../lib/prisma";

const TESTE_CODIGO_BARRAS_PROJECT_ID = "cmssu5na10445a7lfmtlq8ez3";
const EXTERNAL_NAMES = ["teste", "projeto teste video"];

async function main() {
  const dry = process.argv.includes("--dry");

  const codes = await prisma.barcodePoolCode.findMany({
    where: {
      status: "assigned",
      OR: [
        { assignedProjectId: TESTE_CODIGO_BARRAS_PROJECT_ID },
        { assignedProjectId: null, assignedProjectName: { in: EXTERNAL_NAMES } },
      ],
    },
  });

  console.log(`${codes.length} codigo(s) encontrado(s). Modo: ${dry ? "DRY-RUN" : "GRAVANDO"}`);
  for (const c of codes) {
    console.log(`  ${c.code} | projeto="${c.assignedProjectName}" (${c.assignedProjectId ?? "sem id"}) | sku=${c.assignedProductSku ?? "-"}`);
  }
  if (dry) return;

  const result = await prisma.barcodePoolCode.updateMany({
    where: { id: { in: codes.map((c) => c.id) } },
    data: {
      status: "available",
      assignedAt: null,
      assignedProductReviewId: null,
      assignedProductSku: null,
      assignedProjectId: null,
      assignedProjectName: null,
      assignedByUserId: null,
      assignedByUserEmail: null,
    },
  });
  console.log(`\n${result.count} codigo(s) liberado(s) de volta pro pool (status=available, campos assigned* limpos).`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
