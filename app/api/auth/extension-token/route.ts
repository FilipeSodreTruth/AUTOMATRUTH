import { NextResponse } from "next/server";
import { EXTENSION_TOKEN_MAX_AGE_SECONDS } from "@/lib/auth";
import { signToken } from "@/lib/auth-token";

export const dynamic = "force-dynamic";

// Token de curta duracao para os callbacks da extensao Chrome (que nao tem o
// cookie de sessao). Esta rota em si exige sessao valida (via middleware).
export async function GET() {
  const token = await signToken({
    scope: "extension",
    exp: Math.floor(Date.now() / 1000) + EXTENSION_TOKEN_MAX_AGE_SECONDS
  });
  return NextResponse.json({ ok: true, token });
}
