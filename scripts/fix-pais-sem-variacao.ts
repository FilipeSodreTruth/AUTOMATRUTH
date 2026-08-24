// Rebaixa para "simple" os produtos marcados como PAI que nao tem NENHUMA
// variacao apontando pra eles. Pai fantasma trava o codigo de barra em massa
// (a rota /api/products/barcode/assign-bulk exclui pai de proposito, porque pai
// de verdade nao e vendido direto) e ainda sai do export como grade vazia.
//
// Origem do problema: o import de PLANILHA copia a coluna RelationType verbatim
// (lib/ml-import.ts), sem conferir se existe filho. O import do Bling faz certo
// (relationType = variations.length ? "parent" : "simple").
//
// Uso:
//   npx tsx scripts/fix-pais-sem-variacao.ts "MOC DISTRIBUIDORA"          # simulacao
//   npx tsx scripts/fix-pais-sem-variacao.ts "MOC DISTRIBUIDORA" --aplicar # grava
//
// SEM --aplicar nao escreve nada. Sempre rode a simulacao primeiro e confira o
// banco que aparece no cabecalho antes de aplicar.
import { writeFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const nomeProjeto = process.argv[2];
  const aplicar = process.argv.includes("--aplicar");
  if (!nomeProjeto) {
    console.error('Informe o nome do projeto. Ex.: npx tsx scripts/fix-pais-sem-variacao.ts "MOC DISTRIBUIDORA"');
    process.exit(1);
  }

  const banco = (process.env.DATABASE_URL || "").replace(/(:\/\/[^:]+:)[^@]+@/, "$1***@");
  console.log(`banco : ${banco}`);
  console.log(`modo  : ${aplicar ? "APLICAR (grava no banco)" : "simulacao (nao grava nada)"}\n`);

  const projeto = await prisma.project.findFirst({ where: { name: nomeProjeto }, select: { id: true, name: true } });
  if (!projeto) {
    console.error(`Projeto "${nomeProjeto}" nao encontrado.`);
    process.exit(1);
  }

  const produtos = await prisma.productReview.findMany({
    where: { projectId: projeto.id },
    select: { id: true, sku: true, gtin: true, relationType: true, parentSku: true, originalName: true, blingProductId: true }
  });

  // Um pai so e pai de verdade se existe variacao com parentSku igual ao sku dele.
  const skusComFilho = new Set(
    produtos.filter((p) => p.relationType === "variation" && p.parentSku).map((p) => p.parentSku as string)
  );
  const semFilho = produtos.filter((p) => p.relationType === "parent" && (!p.sku || !skusComFilho.has(p.sku)));
  const paisReais = produtos.filter((p) => p.relationType === "parent" && p.sku && skusComFilho.has(p.sku));
  // Pai vindo do BLING nao entra: o import so marca "parent" quando o Bling
  // devolveu variacoes (lib/bling-import.ts:656). Se as filhas nao estao aqui,
  // foi limite de importacao ou variacao sem SKU - o produto E pai de verdade
  // no ERP do cliente, e rebaixar faria o export virar produto simples em vez
  // de grade. Esses ficam pra investigar, nao pra corrigir no chute.
  const paisDoBling = semFilho.filter((p) => p.blingProductId);
  const paisFantasma = semFilho.filter((p) => !p.blingProductId);

  console.log(`projeto        : ${projeto.name} (${produtos.length} produtos)`);
  console.log(`pais de verdade: ${paisReais.length} (mantidos como parent)`);
  console.log(`pais do Bling  : ${paisDoBling.length} sem filha aqui (PULADOS - ver comentario no script)`);
  console.log(`pais fantasma  : ${paisFantasma.length} -> viram "simple"`);
  console.log(`  destes, sem GTIN (destravam o botao de codigo): ${paisFantasma.filter((p) => !p.gtin).length}\n`);

  if (paisReais.length) {
    console.log("mantidos como parent:");
    for (const p of paisReais) console.log(`  sku=${p.sku} "${p.originalName.slice(0, 60)}"`);
    console.log("");
  }
  console.log("amostra dos que mudam:");
  for (const p of paisFantasma.slice(0, 10)) {
    console.log(`  sku=${p.sku} gtin=${p.gtin ?? "(vazio)"} "${p.originalName.slice(0, 50)}"`);
  }
  if (paisFantasma.length > 10) console.log(`  ... e mais ${paisFantasma.length - 10}`);

  if (!aplicar) {
    console.log("\nSimulacao: nada foi gravado. Rode de novo com --aplicar para valer.");
    return;
  }
  if (!paisFantasma.length) {
    console.log("\nNada a fazer.");
    return;
  }

  // Trilha de volta: grava os ids ANTES de escrever, pra desfazer ser um
  // updateMany com esta lista de volta pra "parent".
  const arquivo = `rollback-pais-sem-variacao-${projeto.id}.json`;
  await writeFile(arquivo, JSON.stringify({ projeto: projeto.name, de: "parent", para: "simple", ids: paisFantasma.map((p) => p.id) }, null, 2));
  console.log(`\nlista de rollback salva em ${arquivo}`);

  const { count } = await prisma.productReview.updateMany({
    where: { id: { in: paisFantasma.map((p) => p.id) } },
    data: { relationType: "simple" }
  });
  console.log(`${count} produto(s) atualizados de "parent" para "simple".`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
