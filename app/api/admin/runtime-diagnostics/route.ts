import { NextResponse } from "next/server";
import { getSessionUser, isAdmin } from "@/lib/session";
import { getRuntimeDiagnostics } from "@/lib/runtime-diagnostics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401, headers });
    if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403, headers });

    const snapshot = await getRuntimeDiagnostics();
    return NextResponse.json({ ok: true, snapshot }, { headers });
  } catch {
    return NextResponse.json({ ok: false, error: "Nao foi possivel coletar o diagnostico de recursos." }, { status: 500, headers });
  }
}
