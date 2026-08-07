import { NextResponse } from "next/server";
import { setCapturedCompetitors } from "@/lib/ml-simulation-competitor-cache";

// Callback chamado pela extensao Chrome (protegido pelo middleware via
// scope "extension_pricing_simulation", ver middleware.ts). O payload
// {productResultId, competitors} tem esse nome de campo porque e o mesmo
// formato FIXO que a extensao ja manda pro fluxo real de precificacao
// (tools/ml-pricing-extension/background.js) - aqui productResultId nao e
// um PricingProductResult de verdade, e o flowId opaco gerado no cliente
// pelo simulador. Nao mudamos a extensao, so reinterpretamos o campo.
export async function POST(request: Request) {
  const payload = await request.json().catch(() => ({}));
  const flowId = String(payload.productResultId || "");
  const competitors = Array.isArray(payload.competitors) ? payload.competitors : [];

  if (!flowId) {
    return NextResponse.json({ ok: false, error: "productResultId obrigatorio." }, { status: 400 });
  }

  setCapturedCompetitors(flowId, competitors);
  return NextResponse.json({ ok: true });
}
