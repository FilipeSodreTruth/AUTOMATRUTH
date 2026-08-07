import { NextResponse } from "next/server";
import { EXTENSION_SIMULATION_TOKEN_MAX_AGE_SECONDS } from "@/lib/auth";
import { signToken } from "@/lib/auth-token";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

// Token de curta duracao pro callback da extensao Chrome no fluxo de
// concorrentes do simulador (nao tem productReviewId/projectId - o
// simulador roda fora de um produto real).
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const token = await signToken({
    scope: "extension_pricing_simulation",
    exp: Math.floor(Date.now() / 1000) + EXTENSION_SIMULATION_TOKEN_MAX_AGE_SECONDS
  });
  return NextResponse.json({ ok: true, token });
}
