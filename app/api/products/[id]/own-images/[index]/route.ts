import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { safeFetch, SsrfBlockedError } from "@/lib/safe-fetch";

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

  // safeFetch barra SSRF: a URL armazenada pode ter sido um link cru colado pelo
  // usuario (fallback do rehost), entao revalidamos antes de o servidor baixar.
  let response: Response;
  try {
    response = await safeFetch(imageUrl);
  } catch (e) {
    if (e instanceof SsrfBlockedError) {
      return NextResponse.json({ error: "URL nao permitida" }, { status: 400 });
    }
    return NextResponse.json({ error: "Falha ao baixar a foto" }, { status: 502 });
  }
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
