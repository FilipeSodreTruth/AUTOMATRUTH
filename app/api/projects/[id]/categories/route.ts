import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

async function ensureAccess(projectId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return { error: NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 }) };
  }
  return { project };
}

// Categorias do projeto (operador/admin, nao cliente) - cada uma define a foto de
// referencia dos slots 5/6 de todos os produtos dela (ver /api/products/[id]/category).
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;

  const categories = await prisma.productCategory.findMany({
    where: { projectId: id },
    select: { id: true, name: true, needsExtraPhotos: true, referencePhoto1Url: true, referencePhoto2Url: true, _count: { select: { products: true } } },
    orderBy: { name: "asc" }
  });
  return NextResponse.json({
    ok: true,
    categories: categories.map((c) => ({ id: c.id, name: c.name, needsExtraPhotos: c.needsExtraPhotos, referencePhoto1Url: c.referencePhoto1Url, referencePhoto2Url: c.referencePhoto2Url, productCount: c._count.products }))
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const gate = await gateProjectMutation(id);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const name = String(body?.name ?? "").trim();
  if (!name) return NextResponse.json({ ok: false, error: "Informe o nome da categoria." }, { status: 400 });

  try {
    const category = await prisma.productCategory.create({ data: { projectId: id, name } });
    return NextResponse.json({ ok: true, category });
  } catch (error) {
    if ((error as { code?: string })?.code === "P2002") {
      return NextResponse.json({ ok: false, error: "Ja existe uma categoria com esse nome." }, { status: 409 });
    }
    throw error;
  }
}
