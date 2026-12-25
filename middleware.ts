import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth-token";

// Rotas publicas (sem cookie de sessao):
// - /login e /api/auth/login: fluxo de entrada;
// - /api/ml|bling|olist/oauth/callback: redirects de OAuth (chegam de fora do app);
// - /api/cron/*: protegidas pela PROPRIA rota via Authorization: Bearer CRON_SECRET
//   (o agendador nao tem cookie de sessao; sem excecao aqui o cron nunca roda);
// - /api/codex/layout-spend: mesma ideia - a maquina de quem faz layout Nuvemshop
//   nao tem sessao nem projeto no app, e a rota se protege sozinha pelo header
//   X-Gasto-Token (GASTO_LAYOUT_TOKEN);
// - rotas de callback da extensao Chrome: validadas por token proprio na query.
const PUBLIC_PATHS = new Set([
  "/api/health",
  "/login",
  "/api/auth/login",
  "/api/ml/oauth/callback",
  "/api/bling/oauth/callback",
  "/api/olist/oauth/callback",
  "/api/cron/olist-token-refresh",
  "/api/codex/layout-spend",
  // Servidor do CRM: a rota valida CRM_API_SECRET por conta propria.
  "/api/crm"
]);
const EXTENSION_PATHS = new Set([
  "/api/pricing/competitors/browser-search",
  "/api/curation/browser-source"
]);
// Rotas do robo de imagens (roda no PC do cliente): token proprio na query, scope "robot".
const ROBOT_PATHS = new Set(["/api/images/pending", "/api/images/upload", "/api/images/usage", "/api/images/robot-error", "/api/images/claim", "/api/images/art-direction", "/api/images/style-brief", "/api/images/report-block", "/api/images/robot-scripts", "/api/images/robot-installer"]);
// Varredura de mercado: mesmo escopo "robot" e o MESMO token do robo de imagens.
// Um token so pros dois robos - o operador ja gera esse em /api/images/robot-token.
const ROBOT_PATH_PATTERNS = [/^\/api\/opportunities\/scan\/[^/]+\/(next|capture)$/];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // A vitrine valida sua própria sessão e a autorização no banco.
  if (/^\/vitrine\/[a-f0-9-]{36}(?:\/(?:sessao|acoes))?$/.test(pathname)) return NextResponse.next();
  // A revisão aceita sessão do app OU o acesso do gestor vindo do CRM; ela mesma decide.
  if (/^\/revisao\/[a-z0-9]+(?:\/(?:entrar|acoes))?$/.test(pathname)) return NextResponse.next();
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  const extensionRequirement = extensionRequirementForPath(pathname);
  if (extensionRequirement) {
    const token = extensionRequirement.bearer
      ? bearerToken(request.headers.get("authorization"))
      : request.nextUrl.searchParams.get("token") || "";
    const payload = await verifyToken(token);
    if (
      payload?.scope === extensionRequirement.scope &&
      (
        !extensionRequirement.competitorMode ||
        payload.competitorMode === extensionRequirement.competitorMode
      )
    ) {
      return NextResponse.next();
    }
    return NextResponse.json(
      { ok: false, error: "Token da extensao invalido ou expirado. Volte ao app e monte a fila novamente." },
      { status: 401 }
    );
  }

  if (ROBOT_PATHS.has(pathname) || ROBOT_PATH_PATTERNS.some((padrao) => padrao.test(pathname))) {
    const token = request.nextUrl.searchParams.get("token") || "";
    const payload = await verifyToken(token);
    if (payload?.scope === "robot") return NextResponse.next();
    return NextResponse.json(
      { ok: false, error: "Token do robo invalido ou expirado. Gere outro em /api/images/robot-token." },
      { status: 401 }
    );
  }

  const session = request.cookies.get(SESSION_COOKIE)?.value || "";
  const payload = await verifyToken(session);
  if (payload?.scope === "session") return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    const response = NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
    if (pathname === "/api/admin/runtime-diagnostics") {
      response.headers.set("Cache-Control", "private, no-store");
    }
    return response;
  }

  const loginUrl = new URL("/login", request.url);
  const project = pathname === "/portal" && request.nextUrl.searchParams.get("project");
  if (pathname !== "/") loginUrl.searchParams.set("next", project ? `/portal?project=${encodeURIComponent(project)}` : pathname);
  return NextResponse.redirect(loginUrl);
}

function extensionRequirementForPath(pathname: string) {
  if (/^\/api\/products\/[^/]+\/ml-competitors\/browser-select$/.test(pathname)) {
    return { scope: "extension_pricing_competitors" as const, competitorMode: "select" as const };
  }
  if (/^\/api\/products\/[^/]+\/ml-competitors\/browser-refresh$/.test(pathname)) {
    return { scope: "extension_pricing_competitors" as const, competitorMode: "refresh" as const };
  }
  if (/^\/api\/opportunities\/items\/[^/]+\/browser-capture$/.test(pathname)) {
    return { scope: "extension_opportunity_research" as const, bearer: true as const };
  }
  if (pathname === "/api/pricing/simulate-competitors/capture") {
    return { scope: "extension_pricing_simulation" as const };
  }
  if (EXTENSION_PATHS.has(pathname)) return { scope: "extension" as const };
  return null;
}

function bearerToken(value: string | null) {
  const match = /^Bearer ([^\s]+)$/.exec(value || "");
  return match?.[1] || "";
}

export const config = {
  matcher: ["/((?!_next/|favicon\\.ico|.*\\.(?:png|jpg|jpeg|svg|ico|css|js|map|woff2?)$).*)"]
};
