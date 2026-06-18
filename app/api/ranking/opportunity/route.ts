import { NextResponse } from "next/server";
import { FREE_SHIPPING_THRESHOLD, fetchListingFee, fetchRealShippingCost } from "@/lib/ml-market";
import { getSessionUser } from "@/lib/session";

// Oportunidade de um produto de catalogo (a partir do ranking): quanto SOBRA
// depois das taxas do ML (comissao + custo de envio) - o que o vendedor tem de
// espaco para custo do produto + lucro. Calculado sob demanda (por card).
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const payload = await request.json().catch(() => ({}));
  const categoryId = String(payload.categoryId ?? "").trim();
  const price = Number(payload.price);
  const itemIds: string[] = Array.isArray(payload.itemIds) ? payload.itemIds.map((id: unknown) => String(id)) : [];
  if (!categoryId || !Number.isFinite(price) || price <= 0) {
    return NextResponse.json({ ok: false, error: "categoryId e price sao obrigatorios." }, { status: 400 });
  }

  const [classico, premium, shipping] = await Promise.all([
    fetchListingFee(categoryId, price, "gold_special"),
    fetchListingFee(categoryId, price, "gold_pro"),
    itemIds.length ? fetchRealShippingCost(itemIds) : Promise.resolve(null)
  ]);

  // >= R$79 o frete gratis e obrigatorio (vendedor paga o envio).
  const shippingApplies = price >= FREE_SHIPPING_THRESHOLD;
  const shippingCost = shippingApplies ? shipping ?? 0 : 0;
  const net = (fee: number | null | undefined) =>
    fee == null ? null : Number((price - fee - shippingCost).toFixed(2));

  return NextResponse.json({
    ok: true,
    price,
    shippingApplies,
    shippingCost: shipping,
    classico: classico ? { commission: classico.saleFeeAmount, percentage: classico.percentage, net: net(classico.saleFeeAmount) } : null,
    premium: premium ? { commission: premium.saleFeeAmount, percentage: premium.percentage, net: net(premium.saleFeeAmount) } : null
  });
}
