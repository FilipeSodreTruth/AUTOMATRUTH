import { NextResponse } from "next/server";
import { getSetting, sendWebhook } from "@/lib/webhooks";

export async function POST(request: Request) {
  const payload = await request.json();
  const setting = await getSetting();
  const webhook = await sendWebhook({
    type: "pricing_search",
    envUrl: process.env.N8N_WEBHOOK_PRICING_URL,
    settingUrl: setting.pricingWebhookUrl,
    payload
  });
  return NextResponse.json({ ok: true, webhook });
}
