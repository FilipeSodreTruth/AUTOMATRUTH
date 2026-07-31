import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { getMlConnectionStatus } from "@/lib/meli-client";
import { analyzeSourcingRow } from "@/lib/sourcing-analyze";
import { analysisToItemUpdate } from "@/lib/sourcing-store";

export const dynamic = "force-dynamic";

async function loadItem(id: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) {
    return { error: NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 }) };
  }
  const item = await prisma.sourcingItem.findUnique({ where: { id }, include: { batch: true } });
  if (!item) return { error: NextResponse.json({ ok: false, error: "Item nao encontrado." }, { status: 404 }) };
  if (!isAdmin(user) && item.batch.userId !== user.id) {
    return { error: NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 }) };
  }
  return { item, user };
}

// POST: acoes sobre um item.
// { action: "choose", catalogId, categoryId? } - desempate manual (re-analisa o catalogo escolhido)
// { action: "toggle-chosen", chosen } - marca/desmarca para o shortlist (enviar pra curadoria)
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadItem(id);
  if (loaded.error) return loaded.error;
  const item = loaded.item!;

  const body = await request.json().catch(() => ({}));
  const action = String(body?.action ?? "");

  if (action === "toggle-chosen") {
    const chosen = Boolean(body?.chosen);
    await prisma.sourcingItem.update({ where: { id }, data: { chosen } });
    return NextResponse.json({ ok: true, chosen });
  }

  if (action === "choose") {
    const status = await getMlConnectionStatus();
    if (!status.connected) return NextResponse.json({ ok: false, error: "Conecte o Mercado Livre." }, { status: 400 });
    const catalogId = String(body?.catalogId ?? "").trim();
    if (!catalogId) return NextResponse.json({ ok: false, error: "Informe o catalogo escolhido." }, { status: 400 });
    const categoryId = body?.categoryId ? String(body.categoryId) : null;

    let row: Record<string, any> = {};
    try {
      row = item.rawRow ? JSON.parse(item.rawRow) : { Nome: item.inputName, GTIN: item.gtin ?? "", cost: item.cost };
    } catch {
      row = { Nome: item.inputName, GTIN: item.gtin ?? "", cost: item.cost };
    }

    try {
      const analysis = await analyzeSourcingRow(row, { forceCatalogId: catalogId, forceCategoryId: categoryId });
      const updated = await prisma.sourcingItem.update({
        where: { id },
        data: { ...analysisToItemUpdate(analysis), chosenCatalogId: catalogId }
      });
      return NextResponse.json({ ok: true, itemId: updated.id, analysis });
    } catch (error) {
      return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao re-analisar." }, { status: 502 });
    }
  }

  return NextResponse.json({ ok: false, error: "Acao desconhecida." }, { status: 400 });
}
