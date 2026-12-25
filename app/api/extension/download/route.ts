import { NextResponse } from "next/server";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user || isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Acesso restrito à equipe." }, { status: user ? 403 : 401 });
  }
  if (new URL(request.url).searchParams.get("version") === "1") {
    let version: string | null = null;
    try {
      const response = await fetch("https://api.github.com/repos/FilipeSodreTruth/truth-vendas/releases/latest", {
        next: { revalidate: 300 }, signal: AbortSignal.timeout(4000)
      });
      if (response.ok) {
        const release = await response.json();
        if (/^v[0-9]+[.][0-9]+[.][0-9]+$/.test(release.tag_name) &&
          release.assets?.some((asset: { name: string }) => asset.name === "truth-vendas.zip")) {
          version = release.tag_name.slice(1);
        }
      }
    } catch {
      // O link estável funciona mesmo se o GitHub limitar as consultas de versão.
    }
    return NextResponse.json({ version }, { headers: { "Cache-Control": "private, no-store" } });
  }
  return NextResponse.redirect(
    "https://github.com/FilipeSodreTruth/truth-vendas/releases/latest/download/truth-vendas.zip",
    { status: 307, headers: { "Cache-Control": "private, no-store" } }
  );
}
