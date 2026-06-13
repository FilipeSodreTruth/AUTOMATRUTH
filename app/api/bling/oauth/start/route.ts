import { NextResponse } from "next/server";
import { buildBlingAuthorizationUrl } from "@/lib/bling-client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.redirect(buildBlingAuthorizationUrl());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
