import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { classifyProductCategories } from "@/lib/product-category-import";

// Fecha o registro de importacao com as contagens e o detalhe linha a linha.
// Esse e o unico ponto comum a toda importacao feita pela tela /import
// (SpreadsheetImportForm chama /api/curation/products/process LINHA A LINHA,
// nao /api/curation/products/bulk - so aqui, no fechamento do lote, da pra
// disparar a classificacao por categoria com a lista completa de produtos).
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const payload = await request.json().catch(() => ({}));
  const detail: Array<{ ok?: boolean; productReviewId?: string | null }> = Array.isArray(payload.detail) ? payload.detail : [];
  const batch = await prisma.importBatch.update({
    where: { id },
    data: {
      imported: Number(payload.imported) || 0,
      failed: Number(payload.failed) || 0,
      prohibited: Number(payload.prohibited) || 0,
      detail: toJsonString(payload.detail ?? null) || null
    }
  });

  if (batch.projectId) {
    const importedIds = detail
      .filter((item): item is { ok: true; productReviewId: string } => Boolean(item.ok && item.productReviewId))
      .map((item) => item.productReviewId);
    await classifyProductCategories(batch.projectId, importedIds);
  }

  return NextResponse.json({ ok: true, batchId: batch.id });
}
