// TEMPORARIO / READ-ONLY. Lista as URLs de imagem ja gravadas que sabidamente
// nao sao foto publica (pagina de anuncio do ML, link assinado do Bling,
// /_next/image aninhado) - o que gerava 403 e TimeoutError no otimizador do
// Next em producao (ver spec 2026-09-08-validacao-urls-imagem).
//
// So faz findMany: NAO altera, NAO apaga. A limpeza e uma operacao separada e
// explicita, depois de conferir este relatorio contra o banco de producao:
//
//   npx tsx scripts/diag-invalid-image-urls.ts
import { prisma } from "../lib/prisma";
import { extractStoredImageUrls, isSuspiciousPersistedImageUrl } from "../lib/invalid-image-url";

async function main() {
  const rows: Array<Record<string, unknown>> = [];

  const products = await prisma.productReview.findMany({
    select: {
      id: true,
      originalName: true,
      manualPhotoUrl: true,
      ownImages: true,
      aiReferenceImages: true,
      referencePhotoUrls: true
    }
  });

  for (const product of products) {
    for (const [field, raw] of Object.entries(product)) {
      if (field === "id" || field === "originalName") continue;
      for (const url of extractStoredImageUrls(raw)) {
        if (isSuspiciousPersistedImageUrl(url)) {
          rows.push({ kind: "product", id: product.id, name: product.originalName, field, url });
        }
      }
    }
  }

  const candidates = await prisma.mercadoLivreCandidate.findMany({
    select: { id: true, productReviewId: true, imageUrl: true, pictures: true }
  });

  for (const candidate of candidates) {
    for (const [field, raw] of Object.entries(candidate)) {
      if (field === "id" || field === "productReviewId") continue;
      for (const url of extractStoredImageUrls(raw)) {
        if (isSuspiciousPersistedImageUrl(url)) {
          rows.push({ kind: "candidate", id: candidate.id, productReviewId: candidate.productReviewId, field, url });
        }
      }
    }
  }

  console.log(JSON.stringify({ count: rows.length, rows: rows.slice(0, 100) }, null, 2));
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
