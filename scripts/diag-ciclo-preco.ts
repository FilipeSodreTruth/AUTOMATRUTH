// Diagnostico TEMPORARIO e SOMENTE LEITURA (convencao dos scripts/diag-*.ts):
// investiga os produtos que falharam com "ciclo de preco detectado" na rodada
// de precificacao ML mais recente de um projeto. Nao escreve nada.
// Uso: npx tsx scripts/diag-ciclo-preco.ts fellas
import "./_prod-env";
import { prisma } from "../lib/prisma";

async function main() {
  const termo = process.argv[2] ?? "fellas";
  const projects = await prisma.project.findMany({
    where: { name: { contains: termo, mode: "insensitive" } },
    select: { id: true, name: true }
  });
  console.log("projetos:", projects);
  if (!projects.length) return;

  for (const project of projects) {
    const run = await prisma.pricingRun.findFirst({
      where: { projectId: project.id, marketplace: "mercado_livre" },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, totalRows: true, okRows: true, errorRows: true, sellerReputation: true, sellerType: true }
    });
    console.log("\n== projeto", project.name, "rodada", run);
    if (!run) continue;

    const results = await prisma.pricingProductResult.findMany({
      where: { pricingRunId: run.id },
      select: {
        sku: true, productName: true, status: true, error: true, cost: true,
        currentPrice: true, suggestedPrice: true, desiredMarginPercent: true,
        taxPercent: true, extraPercent: true, extraFixedFee: true,
        buyerFreeShipping: true, categoryId: true, competitorAverage: true,
        scenarios: {
          select: {
            listingTypeId: true, buyerShippingStatus: true, missingContext: true,
            quoteConfidence: true, suggestedPrice: true, shippingCostAmount: true,
            marketplaceFeeAmount: true, mandatoryFreeShipping: true, quoteMetadata: true
          }
        }
      }
    });

    const comCiclo = results.filter((r) =>
      (r.error ?? "").includes("ciclo") ||
      r.scenarios.some((s) => (s.missingContext ?? "").includes("ciclo"))
    );
    console.log(`resultados: ${results.length} | com ciclo: ${comCiclo.length}`);

    for (const r of comCiclo.slice(0, 6)) {
      console.log("\n---", r.sku, "|", r.productName.slice(0, 50));
      console.log("  custo:", r.cost, "precoAtual:", r.currentPrice, "margemDesejada:", r.desiredMarginPercent,
        "imposto%:", r.taxPercent, "extra%:", r.extraPercent, "extraFixo:", r.extraFixedFee,
        "freteComprador:", r.buyerFreeShipping, "categoria:", r.categoryId, "mediaConcorrentes:", r.competitorAverage);
      console.log("  erro:", r.error);
      for (const s of r.scenarios) {
        let requestPrice: unknown = null;
        try { requestPrice = JSON.parse(s.quoteMetadata ?? "{}")?.request?.price; } catch { /* ignore */ }
        console.log(`  [${s.listingTypeId}/${s.buyerShippingStatus}] conf=${s.quoteConfidence} precoUltimaCotacao=${requestPrice} frete=${s.shippingCostAmount} comissao=${s.marketplaceFeeAmount} freteGratisObrig=${s.mandatoryFreeShipping}`);
        console.log("    missingContext:", s.missingContext);
      }
    }
  }
}

main().finally(() => prisma.$disconnect());
