// READ-ONLY: acha produtos com erro "Invalid image file or mode" e disseca as
// fotos de referencia (formato real, modo de cor, canais, tamanho) com o sharp.
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { fromJsonString } from "../lib/json";
import sharp from "sharp";

async function main() {
  const prods = await prisma.productReview.findMany({
    where: { imageGenError: { contains: "Invalid image", mode: "insensitive" } },
    orderBy: { updatedAt: "desc" },
    take: 5,
    select: {
      originalName: true, sku: true, imageGenError: true, updatedAt: true,
      aiReferenceSource: true, aiReferenceImages: true, referencePhotoUrls: true, manualPhotoUrl: true, ownImages: true,
      project: { select: { name: true } }
    }
  });
  console.log(`${prods.length} produto(s) com "Invalid image":\n`);
  for (const p of prods) {
    console.log(`— [${p.project?.name}] ${p.originalName?.slice(0, 50)} (sku ${p.sku ?? "-"})  ${p.updatedAt.toISOString().slice(0, 16)}`);
    console.log(`  erro: ${p.imageGenError?.slice(0, 140)}`);
    console.log(`  fonte de referencia: ${p.aiReferenceSource ?? "anuncio"}`);
    const refs = [
      ...fromJsonString<string[]>(p.aiReferenceImages, []),
      ...fromJsonString<string[]>(p.referencePhotoUrls, []),
      ...(p.manualPhotoUrl ? [p.manualPhotoUrl] : [])
    ].slice(0, 6);
    for (const [i, url] of refs.entries()) {
      try {
        const res = await fetch(url);
        const ct = res.headers.get("content-type");
        const buf = Buffer.from(await res.arrayBuffer());
        let meta = "";
        try {
          const m = await sharp(buf).metadata();
          meta = `formato=${m.format} espaco=${m.space} canais=${m.channels} ${m.width}x${m.height} densidade=${m.density ?? "-"} icc=${m.icc ? "sim" : "nao"}`;
        } catch (e) {
          meta = `SHARP NAO ABRIU: ${e instanceof Error ? e.message.slice(0, 80) : e}`;
        }
        console.log(`  ref ${i + 1}: HTTP ${res.status} ct=${ct} bytes=${buf.length}`);
        console.log(`         ${meta}`);
        console.log(`         magic: ${buf.subarray(0, 12).toString("hex")}`);
      } catch (e) {
        console.log(`  ref ${i + 1}: FETCH FALHOU ${e instanceof Error ? e.message : e}  ${url.slice(0, 80)}`);
      }
    }
    console.log("");
  }
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
