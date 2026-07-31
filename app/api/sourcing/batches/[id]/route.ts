import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

async function loadBatch(id: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) {
    return { error: NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 }) };
  }
  const batch = await prisma.sourcingBatch.findUnique({ where: { id } });
  if (!batch) return { error: NextResponse.json({ ok: false, error: "Lote nao encontrado." }, { status: 404 }) };
  if (!isAdmin(user) && batch.userId !== user.id) {
    return { error: NextResponse.json({ ok: false, error: "Sem acesso a este lote." }, { status: 403 }) };
  }
  return { batch, user };
}

// GET: detalhe do lote + itens (com a analise ja parseada).
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadBatch(id);
  if (loaded.error) return loaded.error;

  const items = await prisma.sourcingItem.findMany({ where: { batchId: id }, orderBy: { createdAt: "asc" } });
  const mapped = items.map((it) => ({
    id: it.id,
    inputName: it.inputName,
    gtin: it.gtin,
    cost: it.cost,
    matched: it.matched,
    matchVia: it.matchVia,
    confidence: it.confidence,
    score: it.score,
    chosen: it.chosen,
    chosenCatalogId: it.chosenCatalogId,
    analyzedAt: it.analyzedAt,
    analysis: it.analysis ? safeParse(it.analysis) : null
  }));
  return NextResponse.json({ ok: true, batch: { id: loaded.batch!.id, name: loaded.batch!.name, status: loaded.batch!.status }, items: mapped });
}

// DELETE: apaga o lote (cascade nos itens).
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadBatch(id);
  if (loaded.error) return loaded.error;
  await prisma.sourcingBatch.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}

function safeParse(json: string) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}
