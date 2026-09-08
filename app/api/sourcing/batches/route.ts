import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { parseCost } from "@/lib/sourcing-store";

export const dynamic = "force-dynamic";

// GET: lista os lotes de sourcing do projeto atual (do usuario; admin ve todos).
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });
  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const batches = await prisma.sourcingBatch.findMany({
    where: { projectId: project.id, ...(isAdmin(user) ? {} : { userId: user.id }) },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { items: true } } }
  });
  const list = await Promise.all(
    batches.map(async (b) => {
      const analyzed = await prisma.sourcingItem.count({ where: { batchId: b.id, analyzedAt: { not: null } } });
      return { id: b.id, name: b.name, status: b.status, total: b._count.items, analyzed, createdAt: b.createdAt };
    })
  );
  return NextResponse.json({ ok: true, batches: list });
}

// POST: cria um lote a partir das linhas da grade.
// body { name?, items: [{ nome, gtin?, cost? }] }
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });
  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const rawItems: any[] = Array.isArray(body?.items) ? body.items : [];
  const items = rawItems
    .map((it) => {
      const nome = String(it?.nome ?? it?.Nome ?? "").trim();
      const gtin = String(it?.gtin ?? it?.GTIN ?? "").replace(/\D/g, "");
      const cost = parseCost(it?.cost ?? it?.Custo);
      return { nome, gtin, cost };
    })
    .filter((it) => it.nome || it.gtin);

  if (!items.length) return NextResponse.json({ ok: false, error: "Nenhum produto valido (precisa de nome ou codigo de barras)." }, { status: 400 });

  const name = String(body?.name ?? "").trim() || `Lista ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`;
  const batch = await prisma.sourcingBatch.create({
    data: {
      name,
      projectId: project.id,
      userId: user.id,
      status: "draft",
      items: {
        create: items.map((it) => ({
          inputName: it.nome || it.gtin,
          gtin: it.gtin || null,
          cost: it.cost,
          rawRow: JSON.stringify({ Nome: it.nome, GTIN: it.gtin, cost: it.cost })
        }))
      }
    },
    include: { items: { select: { id: true, inputName: true, gtin: true, cost: true } } }
  });

  return NextResponse.json({ ok: true, batchId: batch.id, name: batch.name, items: batch.items });
}
