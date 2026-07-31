import { NextResponse } from "next/server";
import { getMlConnectionStatus } from "@/lib/meli-client";
import { getSessionUser, isCliente } from "@/lib/session";
import { analyzeSourcingProduct } from "@/lib/sourcing-analyze";

export const dynamic = "force-dynamic";

// Analisa UM produto (nome + custo opcional) no Mercado Livre: concorrencia, preco,
// comissao/quanto sobra, sinais de demanda e um score. Fase 1 do sourcing (sem
// persistir ainda - so devolve a analise para validar os sinais).
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const status = await getMlConnectionStatus();
  if (!status.connected) {
    return NextResponse.json({ ok: false, error: "Conecte o Mercado Livre (Configuracoes) para analisar produtos." }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const name = String(body?.name || "").trim();
  const costRaw = body?.cost;
  const cost = costRaw != null && costRaw !== "" ? Number(String(costRaw).replace(",", ".")) : null;
  if (!name) return NextResponse.json({ ok: false, error: "Informe o nome do produto." }, { status: 400 });

  try {
    const analysis = await analyzeSourcingProduct(name, cost);
    return NextResponse.json({ ok: true, analysis });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao analisar." }, { status: 502 });
  }
}
