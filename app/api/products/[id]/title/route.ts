import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { normalizeName } from "@/lib/utils";

// Edita o TITULO efetivo do produto pela planilha. Se ja ha texto gerado pela IA,
// atualiza o titleSeo da ultima geracao; senao, atualiza o nome do produto
// (originalName) - que e o que serve de titulo quando nao ha IA.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const product = await prisma.productReview.findUnique({
    where: { id },
    include: { aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 } }
  });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 });
    }
  }

  const body = await request.json().catch(() => ({}));
  const title = String(body?.title ?? "").trim();
  if (!title) return NextResponse.json({ ok: false, error: "Titulo vazio." }, { status: 400 });

  const latestAi = product.aiGenerations[0];
  if (latestAi?.titleSeo) {
    await prisma.aiGeneration.update({ where: { id: latestAi.id }, data: { titleSeo: title } });
    return NextResponse.json({ ok: true, target: "titleSeo" });
  }

  await prisma.productReview.update({
    where: { id },
    data: { originalName: title, normalizedName: normalizeName(title) }
  });
  return NextResponse.json({ ok: true, target: "originalName" });
}
