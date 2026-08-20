// READ-ONLY: estado slot a slot de um projeto - quem espera o quê.
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { fromJsonString } from "../lib/json";

const projArg = process.argv[2] || "Toni";
const SLOTS = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"];

async function main() {
  const projeto = await prisma.project.findFirst({
    where: { name: { contains: projArg, mode: "insensitive" }, deletedAt: null },
    select: { id: true, name: true }
  });
  if (!projeto) { console.log("projeto nao encontrado"); return; }
  const prods = await prisma.productReview.findMany({
    where: { projectId: projeto.id, imageGenApproved: true, useOwnImages: false },
    select: {
      originalName: true, sku: true, imageGenError: true, ownImages: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { titleSeo: true, descriptionHtml: true } },
      images: { select: { slot: true, status: true, updatedAt: true } }
    },
    orderBy: { createdAt: "asc" }
  });
  console.log(`Projeto ${projeto.name}: ${prods.length} produto(s) com geracao liberada\n`);
  const resumo = new Map<string, number>();
  for (const p of prods) {
    const por = (s: string) => p.images.find((i) => i.slot === s);
    const estados = SLOTS.map((s) => {
      const img = por(s);
      if (!img) return `${s.split("-")[0]}:FALTA`;
      const idade = Math.round((Date.now() - img.updatedAt.getTime()) / 60000);
      return `${s.split("-")[0]}:${img.status}${img.status === "generating" ? `(${idade}min)` : ""}`;
    }).join("  ");
    const faltam14 = ["1-fundo-branco", "4-ambientada"].filter((s) => { const i = por(s); return !i || i.status === "rejected"; });
    const faltam23 = ["2-especificacoes", "3-avaliacoes"].filter((s) => { const i = por(s); return !i || i.status === "rejected"; });
    const pend = p.images.filter((i) => i.status === "pending_review").length;
    const temDesc = Boolean((p.aiGenerations[0]?.descriptionHtml || p.aiGenerations[0]?.titleSeo || "").trim());
    let categoria: string;
    if (p.imageGenError) categoria = "PAUSADO COM ERRO";
    else if (faltam14.length && !faltam23.length) categoria = "aguardando ROBO local (1/4)";
    else if (faltam23.length && !temDesc) categoria = "aguardando DESCRICAO (depois worker 2/3)";
    else if (faltam23.length) categoria = "aguardando WORKER (2/3)";
    else if (pend) categoria = "gerado - aguardando REVISAO humana";
    else categoria = "completo";
    resumo.set(categoria, (resumo.get(categoria) ?? 0) + 1);
    if (categoria !== "completo") {
      console.log(`${categoria.padEnd(42)} ${p.originalName?.slice(0, 38).padEnd(38)} ${estados}${p.imageGenError ? `\n  erro: ${p.imageGenError.slice(0, 90)}` : ""}`);
    }
  }
  console.log("\nResumo:");
  for (const [c, n] of [...resumo.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${c}`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
