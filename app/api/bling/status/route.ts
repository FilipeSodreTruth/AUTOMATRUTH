import { NextResponse } from "next/server";
import { getBlingConnectionStatus } from "@/lib/bling-client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getBlingConnectionStatus();
    return NextResponse.json({ ok: true, ...status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
