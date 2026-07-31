import { NextResponse } from "next/server";
import { fetchListingFee } from "@/lib/ml-market";
import { getSessionUser, isCliente } from "@/lib/session";

// Oportunidade de um produto de catalogo (a partir do ranking): quanto SOBRA
// depois da COMISSAO do ML - o espaco para custo do produto + custo de envio + lucro.
// Sem dimensoes, reputacao escolhida e um snapshot de precificacao, envio fica
// explicitamente indisponivel e nao e inferido pelo preco.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const payload = await request.json().catch(() => ({}));
  const categoryId = String(payload.categoryId ?? "").trim();
  const price = Number(payload.price);
  if (!categoryId || !Number.isFinite(price) || price <= 0) {
    return NextResponse.json({ ok: false, error: "categoryId e price sao obrigatorios." }, { status: 400 });
  }

  const [classico, premium] = await Promise.all([
    fetchListingFee(categoryId, price, "gold_special"),
    fetchListingFee(categoryId, price, "gold_pro")
  ]);

  const net = (fee: number | null | undefined) => (fee == null ? null : Number((price - fee).toFixed(2)));

  return NextResponse.json({
    ok: true,
    price,
    shipping: null,
    shippingMessage: "Gere a precificacao com reputacao e embalagem para obter custo e obrigatoriedade oficiais de envio.",
    classico: classico ? { commission: classico.saleFeeAmount, percentage: classico.percentage, net: net(classico.saleFeeAmount) } : null,
    premium: premium ? { commission: premium.saleFeeAmount, percentage: premium.percentage, net: net(premium.saleFeeAmount) } : null
  });
}
