import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { getMlConnectionStatus } from "@/lib/meli-client";
import { analyzeSourcingRow } from "@/lib/sourcing-analyze";
import { analysisToItemUpdate } from "@/lib/sourcing-store";

export const dynamic = "force-dynamic";

// Analisa UM item do lote (client-driven: o front chama 1 a 1, com progresso/parar).
// body { itemId }
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const status = await getMlConnectionStatus();
  if (!status.connected) {
    return NextResponse.json({ ok: false, error: "Conecte o Mercado Livre (Configuracoes) para analisar." }, { status: 400 });
  }

  const batch = await prisma.sourcingBatch.findUnique({ where: { id } });
  if (!batch) return NextResponse.json({ ok: false, error: "Lote nao encontrado." }, { status: 404 });
  if (!isAdmin(user) && batch.userId !== user.id) {
    return NextResponse.json({ ok: false, error: "Sem acesso a este lote." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const itemId = String(body?.itemId ?? "");
  const item = await prisma.sourcingItem.findFirst({ where: { id: itemId, batchId: id } });
  if (!item) return NextResponse.json({ ok: false, error: "Item nao encontrado no lote." }, { status: 404 });

  let row: Record<string, any> = {};
  try {
    row = item.rawRow ? JSON.parse(item.rawRow) : { Nome: item.inputName, GTIN: item.gtin ?? "", cost: item.cost };
  } catch {
    row = { Nome: item.inputName, GTIN: item.gtin ?? "", cost: item.cost };
  }

  try {
    const analysis = await analyzeSourcingRow(row);
    const updated = await prisma.sourcingItem.update({ where: { id: item.id }, data: analysisToItemUpdate(analysis) });
    if (batch.status === "draft") await prisma.sourcingBatch.update({ where: { id }, data: { status: "analyzing" } });
    return NextResponse.json({ ok: true, itemId: updated.id, analysis });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao analisar item." }, { status: 502 });
  }
}
