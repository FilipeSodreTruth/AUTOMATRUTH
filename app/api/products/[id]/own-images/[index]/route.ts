import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

// Proxy de download das FOTOS PROPRIAS ("Ja tenho minhas fotos") do produto, pra
// o botao do GPT forcar o download (Content-Disposition) sem esbarrar em CORS de
// origem externa. Espelha /api/candidates/[id]/images/[index]. Sessao garantida
// pelo middleware global.
export async function GET(_request: Request, context: { params: Promise<{ id: string; index: string }> }) {
  const { id, index } = await context.params;
  const product = await prisma.productReview.findUnique({ where: { id }, select: { ownImages: true } });
  if (!product) return NextResponse.json({ error: "Produto nao encontrado" }, { status: 404 });

  const urls = fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim());
  const imageUrl = urls[Number(index)];
  if (!imageUrl) return NextResponse.json({ error: "Foto nao encontrada" }, { status: 404 });

  const response = await fetch(imageUrl);
  if (!response.ok) {
    return NextResponse.json({ error: "Nao foi possivel baixar a foto" }, { status: response.status });
  }

  const contentType = response.headers.get("content-type") || "image/jpeg";
  const extension = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
  const bytes = await response.arrayBuffer();

  return new NextResponse(bytes, {
    headers: {
      "content-type": contentType,
      "content-disposition": `attachment; filename="produto-${id}-${index}.${extension}"`
    }
  });
}
