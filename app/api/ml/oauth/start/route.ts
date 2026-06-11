import { NextResponse } from "next/server";
import { buildAuthorizationUrl } from "@/lib/meli-client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.redirect(buildAuthorizationUrl());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
