import { NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { exchangeOlistAuthorizationCode, fetchOlistAccountName } from "@/lib/olist-client";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state") || ""; // token assinado carregando o projectId
  const oauthError = searchParams.get("error");

  if (oauthError) {
    return htmlResponse(`<h2>Autorizacao negada pelo Olist</h2><p>${escapeHtml(oauthError)}</p>`, 400);
  }
  // Rota publica: o projectId vem de um state ASSINADO (HMAC + expiracao) emitido
  // no /start. State cru/forjado/expirado e rejeitado aqui.
  const statePayload = await verifyToken(state);
  const projectId = statePayload?.scope === "oauth_state" ? statePayload.projectId || "" : "";
  if (!code || !projectId) {
    return htmlResponse("<h2>Codigo/state invalido ou expirado</h2><p>Abra /api/olist/oauth/start (logado, com um projeto aberto) para iniciar a conexao.</p>", 400);
  }

  try {
    await exchangeOlistAuthorizationCode(code, projectId);
    const accountName = await fetchOlistAccountName(projectId);
    const conta = accountName ? `<p>Conta vinculada: <b>${escapeHtml(accountName)}</b></p>` : "";
    return htmlResponse(
      `<h2>Olist conectado com sucesso ✔</h2>
       ${conta}
       <p>O token sera renovado automaticamente. Pode fechar esta aba.</p>
       <p><a href="/dashboard">Ir para o dashboard</a></p>`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return htmlResponse(`<h2>Falha ao trocar o codigo por token</h2><p>${escapeHtml(message)}</p><p><a href="/api/olist/oauth/start">Tentar novamente</a></p>`, 500);
  }
}

function htmlResponse(body: string, status = 200) {
  return new NextResponse(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Olist OAuth</title></head>
     <body style="font-family: system-ui, sans-serif; max-width: 640px; margin: 64px auto; line-height: 1.5;">${body}</body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
