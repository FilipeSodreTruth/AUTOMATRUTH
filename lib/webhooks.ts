import { prisma } from "@/lib/prisma";
import { toJsonString } from "@/lib/json";

export async function getSetting() {
  return prisma.setting.upsert({
    where: { id: "default" },
    create: { id: "default" },
    update: {}
  });
}

type SendWebhookArgs = {
  type: string;
  envUrl?: string;
  settingUrl?: string | null;
  productReviewId?: string;
  payload: unknown;
};

export async function sendWebhook({ type, envUrl, settingUrl, productReviewId, payload }: SendWebhookArgs) {
  const url = settingUrl || envUrl;
  if (!url) {
    await prisma.webhookLog.create({
      data: { type, productReviewId, direction: "outbound", payload: toJsonString(payload), status: "skipped", error: "Webhook nao configurado" }
    });
    return { skipped: true, reason: "Webhook nao configurado" };
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const text = await response.text();
    const responsePayload = safeJson(text);
    await prisma.webhookLog.create({
      data: {
        type,
        productReviewId,
        url,
        direction: "outbound",
        payload: toJsonString(payload),
        response: toJsonString(responsePayload),
        status: response.ok ? "success" : "error",
        statusCode: response.status
      }
    });
    return { ok: response.ok, status: response.status, response: responsePayload };
  } catch (error) {
    await prisma.webhookLog.create({
      data: {
        type,
        productReviewId,
        url,
        direction: "outbound",
        payload: toJsonString(payload),
        status: "error",
        error: error instanceof Error ? error.message : "Erro desconhecido"
      }
    });
    return { ok: false, error: error instanceof Error ? error.message : "Erro desconhecido" };
  }
}

function safeJson(text: string) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { text };
  }
}
