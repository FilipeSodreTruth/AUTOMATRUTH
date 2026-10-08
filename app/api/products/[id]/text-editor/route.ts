import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Texto e fotos da fonte confirmada são usados apenas quando o editor abre.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  const { id } = await context.params;
  const product = await prisma.productReview.findUnique({
    where: { id },
    select: {
      id: true, originalName: true,
      project: { select: { id: true, ownerId: true, deletedAt: true, archivedAt: true } },
      decisions: {
        orderBy: { createdAt: "desc" }, take: 1,
        select: { id: true, decision: true, candidateId: true, candidate: {
          select: { id: true, imageUrl: true, pictures: true, permalink: true,
            mlItemId: true, mlProductId: true, title: true, name: true }
        } }
      },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { titleSeo: true, descriptionHtml: true } }
    }
  });
  if (!product?.project || product.project.deletedAt || product.project.archivedAt || !(await ensureProjectAccess(user, product.project))) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  }
  const { project: _project, ...editorProduct } = product;
  return NextResponse.json({ ok: true, product: editorProduct }, { headers: { "cache-control": "private, no-store" } });
}

export const dynamic = "force-dynamic";
