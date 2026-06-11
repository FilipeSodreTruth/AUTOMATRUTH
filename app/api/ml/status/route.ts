import { NextResponse } from "next/server";
import { getMlConnectionStatus, meliFetch } from "@/lib/meli-client";

export const dynamic = "force-dynamic";

export async function GET() {
  const status = await getMlConnectionStatus();
  if (!status.connected) {
    return NextResponse.json({ connected: false, hint: "Abra /api/ml/oauth/start para conectar." });
  }
  const me = await meliFetch("/users/me");
  return NextResponse.json({
    connected: true,
    tokenExpiresAt: status.expiresAt,
    mlUserId: status.mlUserId,
    scope: status.scope,
    apiCheck: { status: me.status, nickname: me.body?.nickname ?? null }
  });
}
