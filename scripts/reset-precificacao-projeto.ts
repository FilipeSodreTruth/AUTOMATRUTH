// TEMPORARIO: reset da precificacao de um projeto, autorizado pelo dono em
// 2026-08-27. Apaga as rodadas do projeto (cascade nos resultados/cenarios/
// concorrentes) e zera os agregados de preco ML nos produtos do projeto.
import "./_prod-env";
import { prisma } from "../lib/prisma";

const PROJECT_ID = "cmtabtcbb02g6fhu1embqhawa"; // Mecanica Forte

async function main() {
  const project = await prisma.project.findUnique({
    where: { id: PROJECT_ID },
    select: { name: true }
  });
  if (!project) throw new Error("Projeto nao encontrado - nada foi apagado.");

  const antes = await prisma.pricingProductResult.count({
    where: { pricingRun: { projectId: PROJECT_ID } }
  });
  const runs = await prisma.pricingRun.deleteMany({ where: { projectId: PROJECT_ID } });
  const produtos = await prisma.productReview.updateMany({
    where: { projectId: PROJECT_ID, mlPricedAt: { not: null } },
    data: {
      mlSuggestedPrice: null,
      mlCompetitorAverage: null,
      mlShippingCost: null,
      mlFeePercent: null,
      mlPricedAt: null
    }
  });

  console.log(`${project.name}: rodadas ${runs.count}, resultados ${antes}, produtos zerados ${produtos.count}`);
  console.log("restantes:", await prisma.pricingProductResult.count({
    where: { pricingRun: { projectId: PROJECT_ID } }
  }));
}

main().finally(() => prisma.$disconnect());
