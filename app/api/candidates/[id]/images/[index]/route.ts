import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export async function GET(_request: Request, context: { params: Promise<{ id: string; index: string }> }) {
  const { id, index } = await context.params;
  const candidate = await prisma.mercadoLivreCandidate.findUnique({ where: { id } });
  if (!candidate) return NextResponse.json({ error: "Candidato nao encontrado" }, { status: 404 });

  const images = candidateImages(candidate.imageUrl, candidate.pictures);
  const imageUrl = images[Number(index)];
  if (!imageUrl) return NextResponse.json({ error: "Imagem nao encontrada" }, { status: 404 });

  const response = await fetch(imageUrl);
  if (!response.ok) {
    return NextResponse.json({ error: "Nao foi possivel baixar a imagem original" }, { status: response.status });
  }

  const contentType = response.headers.get("content-type") || "image/jpeg";
  const extension = extensionFromType(contentType);
  const bytes = await response.arrayBuffer();

  return new NextResponse(bytes, {
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename=\"ml-${candidate.mlItemId || candidate.mlProductId || candidate.id}-${index}.${extension}\"`
    }
  });
}

function candidateImages(imageUrl?: string | null, pictures?: string | null) {
  const parsed = fromJsonString<any[]>(pictures, []);
  const urls = parsed
    .map((picture) => {
      if (typeof picture === "string") return picture;
      return picture?.secure_url || picture?.url;
    })
    .filter(Boolean);
  if (imageUrl) urls.unshift(imageUrl);
  return [...new Set(urls)];
}

function extensionFromType(contentType: string) {
  if (contentType.includes("png")) return "png";
  if (contentType.includes("webp")) return "webp";
  return "jpg";
}
