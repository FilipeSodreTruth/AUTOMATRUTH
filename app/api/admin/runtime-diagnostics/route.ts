import { readFile } from "node:fs/promises";
import { withProductionPoolDefaults } from "@/lib/prisma-url";
import { NextResponse } from "next/server";
import { getSessionUser, isAdmin } from "@/lib/session";
import { getRuntimeDiagnostics } from "@/lib/runtime-diagnostics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401, headers });
    if (!isAdmin(user)) return NextResponse.json({ ok: false, error: "Sem acesso." }, { status: 403, headers });

    const snapshot = await getRuntimeDiagnostics();
    const infrastructure = new URL(request.url).searchParams.get("infra") === "1"
      ? await inspectInfrastructure() : undefined;
    return NextResponse.json({ ok: true, snapshot, infrastructure }, { headers });
  } catch {
    return NextResponse.json({ ok: false, error: "Nao foi possivel coletar o diagnostico de recursos." }, { status: 500, headers });
  }
}

// Somente parâmetros numéricos e um indicador de montagem. Não devolver URLs ou caminhos.
async function inspectInfrastructure() {
  const db = withProductionPoolDefaults(process.env.DATABASE_URL, process.env.NODE_ENV === "production");
  const params = db ? new URL(db).searchParams : null;
  function numberParam(key: string) {
    const value = params?.get(key);
    return value && /^\d+$/.test(value) ? Number(value) : null;
  }
  const mounts = await readFile("/proc/self/mountinfo", "utf8").catch(() => null);
  return {
    connectionLimit: numberParam("connection_limit"),
    poolTimeout: numberParam("pool_timeout"),
    imageCacheMount: mounts?.split("\n").some((line) => line.split(" ")[4] === "/app/.next/cache/images") ?? null
  };
}
