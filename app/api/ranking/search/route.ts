import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { searchBestsellers } from "@/lib/ml-ranking";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

// Busca os mais vendidos de um nicho direto na API do ML (sem n8n) e salva o
// resultado em RankingResult (historico + cache da ultima busca por nicho).
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const payload = await request.json().catch(() => ({}));
  const niche = String(payload.nicho ?? payload.niche ?? "").trim();
  if (!niche) return NextResponse.json({ ok: false, error: "Informe um nicho." }, { status: 400 });

  const data = await searchBestsellers(niche);
  if (!data.items.length) {
    return NextResponse.json({ ok: false, error: data.categoryId ? "Nenhum mais-vendido encontrado para esse nicho." : "Nicho nao encontrado no Mercado Livre." }, { status: 404 });
  }

  await prisma.rankingResult.create({
    data: { niche: data.categoryName ? `${niche} (${data.categoryName})` : niche, results: toJsonString(data.items) || "[]" }
  });

  return NextResponse.json({ ok: true, ...data });
}
