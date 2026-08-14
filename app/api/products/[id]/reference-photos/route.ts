import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: { id: true, projectId: true } });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

// Salva quais fotos do anuncio o usuario escolheu para a IA usar de referencia.
// body { urls: string[] }. Lista vazia = usar todas (limpa a selecao).
// Como as fotos de referencia mudaram, INVALIDA a direcao de arte cacheada para o
// diretor regerar o brief com as novas fotos na proxima geracao.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;

  const body = await request.json().catch(() => ({}));
  const urls = Array.isArray(body?.urls)
    ? [...new Set(body.urls.map((u: unknown) => String(u || "").trim()).filter((u: string) => /^https?:\/\//i.test(u)))]
    : [];

  await prisma.productReview.update({
    where: { id },
    data: {
      referencePhotoUrls: urls.length ? JSON.stringify(urls) : null,
      // selecao mudou -> brief do diretor fica obsoleto
      imageArtDirection: null,
      imageArtDirectionAt: null,
    },
  });
  return NextResponse.json({ ok: true, count: urls.length });
}
