import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-dynamic";

// Serve o instalador do Mac como texto puro, pro `curl ... | bash` do
// LEIA-ME-MAC.txt. Substitui raw.githubusercontent.com, que da 404 em repo
// privado. Auth: token scope "robot" na query (middleware) - o token ja vai na
// linha de instalacao gerada por buildReadmeMac.
export async function GET() {
  const sh = await readFile(join(process.cwd(), "scripts", "instalar-robo-mac.sh"), "utf8");
  return new NextResponse(sh, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
