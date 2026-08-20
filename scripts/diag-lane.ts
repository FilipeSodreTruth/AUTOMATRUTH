// READ-ONLY: por que uma lane processa N produtos com $0? Reproduz as checagens
// do processProduct para cada elegivel do time e classifica o motivo do skip.
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { fromJsonString } from "../lib/json";
import { pendingWorkerSlots } from "../lib/text-image-eligibility";
import { resolveAiReferenceUrls } from "../lib/candidate-media";

const teamName = process.argv[2] || "ALPHA I";

async function main() {
  const team = await prisma.team.findFirst({ where: { name: teamName } });
  if (!team) { console.log("time nao encontrado"); return; }
  const now = Date.now();
  const products = await prisma.productReview.findMany({
    where: { imageGenApproved: true, useOwnImages: false, project: { owner: { teamId: team.id } } },
    select: {
      id: true, originalName: true, sku: true, ownImages: true,
      aiReferenceSource: true, aiReferenceImages: true, referencePhotoUrls: true, manualPhotoUrl: true,
      decisions: { orderBy: { createdAt: "desc" }, take: 1, select: { candidateId: true } },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { titleSeo: true, descriptionHtml: true } },
      images: { select: { slot: true, status: true, updatedAt: true } },
      project: { select: { name: true, owner: { select: { clientAccountId: true } } } }
    }
  });
  const porMotivo = new Map<string, number>();
  const porProjeto = new Map<string, number>();
  const amostras = new Map<string, string[]>();
  for (const p of products) {
    const isClient = Boolean(p.project?.owner?.clientAccountId);
    const slots = pendingWorkerSlots(p.images, now, { allSlots: isClient });
    let motivo: string;
    if (fromJsonString<string[]>(p.ownImages, []).some((u) => typeof u === "string" && u.trim())) motivo = "fotos proprias (skip ok)";
    else if (!slots.length) motivo = "sem slots pendentes (nao entra na fila)";
    else if (!((p.aiGenerations[0]?.descriptionHtml || p.aiGenerations[0]?.titleSeo || "").trim())) motivo = "SEM DESCRICAO aprovada/gerada";
    else {
      const cand = p.decisions[0]?.candidateId
        ? await prisma.mercadoLivreCandidate.findUnique({ where: { id: p.decisions[0].candidateId }, select: { id: true, imageUrl: true, pictures: true } })
        : null;
      const refs = resolveAiReferenceUrls({
        aiReferenceSource: p.aiReferenceSource,
        aiReferenceImages: p.aiReferenceImages,
        referencePhotoUrls: p.referencePhotoUrls,
        manualPhotoUrl: p.manualPhotoUrl,
        candidate: cand
      });
      motivo = !refs.length ? "SEM FOTO DE REFERENCIA" : `GERARIA (${slots.join(",")})`;
    }
    porMotivo.set(motivo, (porMotivo.get(motivo) ?? 0) + 1);
    porProjeto.set(p.project?.name ?? "?", (porProjeto.get(p.project?.name ?? "?") ?? 0) + 1);
    const lista = amostras.get(motivo) ?? [];
    if (lista.length < 6) lista.push(`[${p.project?.name}] ${p.originalName?.slice(0, 40)} (sku ${p.sku ?? "-"})`);
    amostras.set(motivo, lista);
  }
  console.log(`Time ${teamName}: ${products.length} produto(s) com geracao liberada\n`);
  console.log("Por projeto:");
  for (const [proj, n] of [...porProjeto.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${proj}`);
  console.log("\nPor motivo:");
  for (const [motivo, n] of [...porMotivo.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${n}\t${motivo}`);
    for (const a of amostras.get(motivo) ?? []) console.log(`\t  ${a}`);
  }
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
