import "./_prod-env";
import { prisma } from "../lib/prisma";
import { fromJsonString } from "../lib/json";
import sharp from "sharp";

async function raioX(rotulo: string, url: string) {
  const res = await fetch(url);
  const buf = Buffer.from(await res.arrayBuffer());
  const m = await sharp(buf).metadata();
  console.log(`${rotulo}`);
  console.log(`  ${url.slice(0, 100)}`);
  console.log(`  formato=${m.format} ${m.width}x${m.height} espaco=${m.space} canais=${m.channels} profundidade=${m.depth}`);
  console.log(`  progressive=${m.isProgressive} orientacaoEXIF=${m.orientation ?? "-"} chroma=${m.chromaSubsampling ?? "-"} icc=${m.icc ? m.icc.length + "b" : "nao"} exif=${m.exif ? m.exif.length + "b" : "nao"} paginas=${m.pages ?? "-"}`);
}

async function main() {
  // Ref que FALHA (Cutelaria, fonte own)
  const ruim = await prisma.productReview.findFirst({
    where: { sku: "FPIC", imageGenError: { contains: "Invalid image", mode: "insensitive" } },
    select: { aiReferenceImages: true, referencePhotoUrls: true, manualPhotoUrl: true }
  });
  const urlRuim = [
    ...fromJsonString<string[]>(ruim?.aiReferenceImages ?? null, []),
    ...fromJsonString<string[]>(ruim?.referencePhotoUrls ?? null, []),
    ...(ruim?.manualPhotoUrl ? [ruim.manualPhotoUrl] : [])
  ][0];
  await raioX("=== REF QUE FALHA (Cutelaria, minhas fotos) ===", urlRuim);

  // Ref que FUNCIONA: candidato vinculado do produto Mattos que gerou 13:47
  const bom = await prisma.productReview.findFirst({
    where: { originalName: { contains: "Canecas Vibrantes", mode: "insensitive" } },
    select: {
      decisions: { orderBy: { createdAt: "desc" }, take: 1, select: { candidateId: true } },
      aiReferenceImages: true, referencePhotoUrls: true, manualPhotoUrl: true, aiReferenceSource: true
    }
  });
  let urlBom: string | undefined = [
    ...fromJsonString<string[]>(bom?.aiReferenceImages ?? null, []),
    ...fromJsonString<string[]>(bom?.referencePhotoUrls ?? null, []),
    ...(bom?.manualPhotoUrl ? [bom.manualPhotoUrl] : [])
  ][0];
  if (!urlBom && bom?.decisions[0]?.candidateId) {
    const cand = await prisma.mercadoLivreCandidate.findUnique({ where: { id: bom.decisions[0].candidateId }, select: { imageUrl: true } });
    urlBom = cand?.imageUrl ?? undefined;
  }
  if (urlBom) await raioX("\n=== REF QUE FUNCIONA (Mattos, gerou 13:47) ===", urlBom);
  else console.log("\nref boa nao encontrada");
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
