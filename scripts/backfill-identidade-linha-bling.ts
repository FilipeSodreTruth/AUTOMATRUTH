// TEMPORARIO. Backfill dos produtos ja importados do Bling ANTES do fix: copia
// Nome/Codigo/GTIN das colunas pra dentro do rawSpreadsheetData. Sem isso a busca
// do ML barra o produto em "sem_dados" e nunca chama a API (ver
// app/api/products/[id]/relookup/route.ts).
//
// So ACRESCENTA chave que falta - nunca troca valor existente.
// Dry-run por padrao; `--apply` grava.
import { prisma } from "@/lib/prisma";
import { fromJsonString, toJsonString } from "@/lib/json";

const APPLY = process.argv.includes("--apply");
// Sem --projeto, roda em TODO projeto que tenha produto vindo do Bling.
const PROJETO = process.argv.includes("--projeto") ? process.argv[process.argv.indexOf("--projeto") + 1] : null;

async function main() {
  const produtos = await prisma.productReview.findMany({
    where: { blingProductId: { not: null }, ...(PROJETO ? { project: { name: { contains: PROJETO, mode: "insensitive" } } } : {}) },
    select: { id: true, sku: true, gtin: true, originalName: true, rawSpreadsheetData: true,
      project: { select: { name: true } } },
  });

  const pendentes: Array<{ id: string; projeto: string; linha: Record<string, unknown> }> = [];
  for (const p of produtos) {
    const linha = fromJsonString<Record<string, unknown>>(p.rawSpreadsheetData, {});
    const antes = JSON.stringify(linha);
    if (!String(linha.Nome ?? "").trim() && p.originalName?.trim()) linha.Nome = p.originalName.trim();
    if (!String(linha.Codigo ?? "").trim() && p.sku?.trim()) linha.Codigo = p.sku.trim();
    if (!String(linha.GTIN ?? "").trim() && p.gtin?.trim()) linha.GTIN = p.gtin.trim();
    if (JSON.stringify(linha) !== antes) pendentes.push({ id: p.id, projeto: p.project?.name ?? "-", linha });
  }

  const porProjeto: Record<string, number> = {};
  for (const x of pendentes) porProjeto[x.projeto] = (porProjeto[x.projeto] ?? 0) + 1;
  console.log(`produtos vindos do Bling: ${produtos.length} | sem identidade na linha: ${pendentes.length}`);
  console.log("por projeto:", porProjeto);

  if (!APPLY) { console.log("DRY-RUN: nada gravado."); return; }
  let ok = 0;
  for (const x of pendentes) {
    await prisma.productReview.update({ where: { id: x.id }, data: { rawSpreadsheetData: toJsonString(x.linha) } });
    ok++;
  }
  console.log(`atualizados: ${ok}`);
}
main().finally(() => prisma.$disconnect());
