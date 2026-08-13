import { NextResponse } from "next/server";
import { normalizeBarcodeLines } from "@/lib/barcode-pool";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

// Importa um lote de codigo de barra (colado, 1 por linha) pro pool interno.
// Admin-only: mexe num recurso finito e comprado pela empresa.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const raw = String(body.codes ?? "");
  const { valid, invalid } = normalizeBarcodeLines(raw);

  if (!valid.length) {
    return NextResponse.json({ ok: true, imported: 0, skipped: 0, invalid: invalid.length });
  }

  const existing = await prisma.barcodePoolCode.findMany({
    where: { code: { in: valid } },
    select: { code: true }
  });
  const existingCodes = new Set(existing.map((row) => row.code));
  const toInsert = valid.filter((code) => !existingCodes.has(code));

  if (toInsert.length) {
    await prisma.barcodePoolCode.createMany({
      data: toInsert.map((code) => ({ code, importedBy: user.email })),
      skipDuplicates: true
    });
  }

  return NextResponse.json({
    ok: true,
    imported: toInsert.length,
    skipped: valid.length - toInsert.length,
    invalid: invalid.length
  });
}
