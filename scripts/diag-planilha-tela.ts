// Diagnostico TEMPORARIO e SOMENTE LEITURA: monta a planilha de precificacao a
// partir do dado real do projeto e confere, linha a linha, que no preco cotado
// a formula reproduz exatamente o que a tela mostra (taxas, lucro e margem).
// Uso: npx tsx scripts/diag-planilha-tela.ts fellas /tmp/saida.xlsx
import "./_prod-env";
import ExcelJS from "exceljs";
import { prisma } from "../lib/prisma";
import { addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow } from "../lib/pricing-sheet";
import { toPricingDecision } from "../lib/pricing-decision-view";

const round2 = (v: number) => Number(v.toFixed(2));

async function main() {
  const termo = process.argv[2] ?? "fellas";
  const saida = process.argv[3] ?? "/tmp/planilha.xlsx";
  const project = await prisma.project.findFirst({
    where: { name: { contains: termo, mode: "insensitive" } },
    select: { id: true, name: true }
  });
  if (!project) return console.log("projeto nao encontrado");

  const [ml, shopee, tiktok] = await Promise.all(
    (["mercado_livre", "shopee", "tiktok"] as const).map((marketplace) =>
      prisma.pricingRun.findFirst({
        where: { projectId: project.id, marketplace },
        orderBy: { createdAt: "desc" },
        include: { results: true }
      })
    )
  );

  const workbook = new ExcelJS.Workbook();
  const abaMl = addPricingSheet(workbook, "Mercado Livre", (ml?.results ?? []).map(buildMlSheetRow));
  addPricingSheet(workbook, "Shopee", (shopee?.results ?? []).map(buildShopeeSheetRow));
  addPricingSheet(workbook, "TikTok Shop", (tiktok?.results ?? []).map(buildTikTokSheetRow));
  await workbook.xlsx.writeFile(saida);
  console.log(`projeto ${project.name} | ML ${ml?.results.length ?? 0} linhas -> ${saida}`);

  let conferidas = 0;
  let divergentes = 0;
  (ml?.results ?? []).forEach((result, index) => {
    if (result.suggestedPrice == null) return;
    const linha = abaMl.getRow(3 + index);
    const taxas = linha.getCell(11).value as { result: number };
    const lucro = linha.getCell(13).value as { result: number };
    const margem = linha.getCell(14).value as { result: number };
    const alvo = linha.getCell(16).value as { result: number | string };

    // O que a TELA mostra pra esse mesmo produto:
    const tela = toPricingDecision(result);
    const taxasTela = round2(
      (result.marketplaceFeeAmount ?? 0) + (tela.taxAmount ?? 0) + (tela.extraFeeAmount ?? 0)
    );
    const margemTela = tela.profit != null ? tela.profit / result.suggestedPrice : null;

    const okTaxas = Math.abs(taxas.result - taxasTela) < 0.005;
    const okLucro = tela.profit == null || Math.abs(lucro.result - tela.profit) < 0.005;
    const okMargem = margemTela == null || Math.abs(margem.result - margemTela) < 0.00005;
    conferidas++;
    if (!(okTaxas && okLucro && okMargem)) {
      divergentes++;
      console.log(`  DIVERGE ${result.sku}: taxas ${taxas.result} vs tela ${taxasTela} | lucro ${lucro.result} vs ${tela.profit} | margem ${margem.result} vs ${margemTela}`);
    } else if (conferidas <= 3) {
      console.log(`  ok ${result.sku}: preco ${result.suggestedPrice} | taxas ${taxas.result} | lucro ${lucro.result} | margem ${(margem.result * 100).toFixed(2)}% | alvo ${alvo?.result}`);
    }
  });
  console.log(`\nlinhas com preco conferidas: ${conferidas} | divergentes: ${divergentes}`);
}

main().finally(() => prisma.$disconnect());
