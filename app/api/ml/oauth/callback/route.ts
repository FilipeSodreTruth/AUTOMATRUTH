import { NextResponse } from "next/server";
import { exchangeAuthorizationCode } from "@/lib/meli-client";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error");

  if (oauthError) {
    return htmlResponse(`<h2>Autorizacao negada pelo Mercado Livre</h2><p>${escapeHtml(oauthError)}</p>`, 400);
  }
  if (!code) {
    return htmlResponse("<h2>Codigo de autorizacao ausente</h2><p>Abra /api/ml/oauth/start para iniciar a conexao.</p>", 400);
  }

  try {
    const data = await exchangeAuthorizationCode(code);
    return htmlResponse(
      `<h2>Mercado Livre conectado com sucesso ✔</h2>
       <p>Usuario ML: <strong>${escapeHtml(String(data.user_id ?? "?"))}</strong></p>
       <p>O token sera renovado automaticamente. Pode fechar esta aba.</p>
       <p><a href="/api/ml/diagnostics">Rodar diagnostico dos endpoints</a> · <a href="/dashboard">Ir para o dashboard</a></p>`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return htmlResponse(`<h2>Falha ao trocar o codigo por token</h2><p>${escapeHtml(message)}</p><p><a href="/api/ml/oauth/start">Tentar novamente</a></p>`, 500);
  }
}

function htmlResponse(body: string, status = 200) {
  return new NextResponse(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Mercado Livre OAuth</title></head>
     <body style="font-family: system-ui, sans-serif; max-width: 640px; margin: 64px auto; line-height: 1.5;">${body}</body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
