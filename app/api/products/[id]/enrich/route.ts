import { NextResponse } from "next/server";
import { applyEnrichment, computeEnrichmentProposal, type EnrichProposal } from "@/lib/enrich-product";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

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
  return { ok: true as const };
}

// Calcula (sem gravar) os campos faltantes da planilha para revisao.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  try {
    const result = await computeEnrichmentProposal(id);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao calcular." }, { status: 500 });
  }
}

// Grava os campos aceitos na planilha.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  try {
    const body = await request.json().catch(() => ({}));
    const accepted: EnrichProposal[] = Array.isArray(body?.accepted) ? body.accepted : [];
    if (!accepted.length) return NextResponse.json({ ok: false, error: "Nada selecionado." }, { status: 400 });
    const applied = await applyEnrichment(id, accepted);
    return NextResponse.json({ ok: true, applied });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao aplicar." }, { status: 500 });
  }
}
