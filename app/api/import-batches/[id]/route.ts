import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Fecha o registro de importacao com as contagens e o detalhe linha a linha.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const payload = await request.json().catch(() => ({}));
  const batch = await prisma.importBatch.update({
    where: { id },
    data: {
      imported: Number(payload.imported) || 0,
      failed: Number(payload.failed) || 0,
      prohibited: Number(payload.prohibited) || 0,
      detail: toJsonString(payload.detail ?? null) || null
    }
  });
  return NextResponse.json({ ok: true, batchId: batch.id });
}
