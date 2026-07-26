import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Health check do orquestrador: nao exige sessao nem acessa o banco.
export function GET() {
  return NextResponse.json({ ok: true });
}
