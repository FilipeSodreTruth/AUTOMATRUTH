import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { refreshOlistTokens } from "@/lib/olist-client";
import { toJsonString } from "@/lib/json";

export const dynamic = "force-dynamic";

// Cron keep-alive dos tokens do Olist/Tiny. O refresh token do Keycloak expira em
// ~24h E ROTACIONA a cada uso: sem renovacao periodica a conexao morre sozinha.
// Quem chama esta rota e o servico `olist-cron` do EasyPanel, enviando o CRON_SECRET
// como Bearer. Nada no repo agenda cron: rota nova so roda depois que o dono criar
// o agendamento no painel. Renova TODOS os projetos conectados, sequencialmente, a cada run.

// Indicios de que o refresh token nao vale mais (reconectar): o Keycloak devolve
// invalid_grant e o refreshOlistTokens sinaliza "expirada" quando ja passou o prazo.
function isDeadRefresh(error?: string): boolean {
  const e = String(error || "").toLowerCase();
  return e.includes("invalid_grant") || e.includes("expirada");
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  // Sem CRON_SECRET no ambiente nao ha como proteger a rota: recusa (503).
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET nao configurado no ambiente." },
      { status: 503 }
    );
  }
  // Header authorization: Bearer ${CRON_SECRET}.
  const auth = request.headers.get("authorization");
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Nao autorizado." }, { status: 401 });
  }

  const now = new Date();
  // So projetos com refresh token E que ainda nao expirou (ou sem prazo definido).
  const apps = await prisma.projectOlistApp.findMany({
    where: {
      refreshToken: { not: null },
      OR: [{ refreshTokenExpiresAt: null }, { refreshTokenExpiresAt: { gt: now } }]
    },
    select: { projectId: true }
  });

  let refreshed = 0;
  let failed = 0;
  const expired: string[] = [];

  // Sequencial de proposito: pouco volume e evita estourar o rate limit da Tiny.
  for (const app of apps) {
    const result = await refreshOlistTokens(app.projectId);
    if (result.ok) {
      refreshed++;
      continue;
    }
    failed++;
    // Refresh invalido = conexao morta: limpa os tokens (mantem clientId/secret e
    // accountName) para a UI oferecer "reconectar". Best-effort por projeto.
    if (isDeadRefresh(result.error)) {
      try {
        await prisma.projectOlistApp.update({
          where: { projectId: app.projectId },
          data: { accessToken: null, refreshToken: null, expiresAt: null, refreshTokenExpiresAt: null }
        });
        expired.push(app.projectId);
      } catch {
        // Falha ao marcar como morta nao derruba o lote.
      }
    }
  }

  const summary = { total: apps.length, refreshed, failed, expired: expired.length };
  // Auditoria do lote (best-effort: log nunca derruba a resposta do cron).
  try {
    await prisma.webhookLog.create({
      data: {
        type: "olist_token_refresh",
        direction: "outbound",
        status: failed ? "error" : "success",
        response: toJsonString(summary)
      }
    });
  } catch {
    // ignora falha de log
  }

  return NextResponse.json({ ok: true, total: apps.length, refreshed, failed, expired });
}
