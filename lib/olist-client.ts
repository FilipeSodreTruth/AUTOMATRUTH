import { prisma } from "@/lib/prisma";
import { toJsonString } from "@/lib/json";

// Cliente da API v3 do Olist ERP / Tiny (OAuth 2.0 via Keycloak) POR PROJETO:
// o app OAuth e criado NA CONTA TINY DO CLIENTE (configuracoes > Aplicativos),
// entao NAO existe app unico da empresa - clientId/secret sempre do projeto.
// Access token dura ~4h; o refresh token ROTACIONA a cada uso e expira em ~24h
// (passou disso, o usuario precisa reconectar). Espelha o padrao do bling-client.
const OLIST_API_BASE = "https://api.tiny.com.br/public-api/v3";
const OLIST_AUTH_URL = "https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth";
const OLIST_TOKEN_URL = "https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token";
const TOKEN_REFRESH_MARGIN_MS = 120_000;
const MAX_RETRIES = 3;

export type OlistResponse<T = any> = {
  ok: boolean;
  status: number;
  body: T;
  unconfirmed?: boolean;
};

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in?: number;
  token_type?: string;
  scope?: string;
};

export function olistRedirectUri() {
  return (
    process.env.OLIST_REDIRECT_URI ||
    `${process.env.APP_BASE_URL || "http://localhost:3000"}/api/olist/oauth/callback`
  );
}

export async function getProjectOlistApp(projectId: string) {
  return prisma.projectOlistApp.findUnique({ where: { projectId } });
}

// Credenciais do app Olist do projeto. SEM fallback de env: o app e criado na
// conta Tiny de cada cliente, entao ou o projeto cadastrou, ou nao ha o que usar.
export async function getOlistCredentials(projectId: string): Promise<{ clientId: string; clientSecret: string }> {
  const app = await getProjectOlistApp(projectId);
  if (app?.clientId && app?.clientSecret) {
    return { clientId: app.clientId, clientSecret: app.clientSecret };
  }
  throw new Error("App Olist deste projeto nao configurado. Cadastre o Client ID/Secret do app criado na conta Tiny do cliente (configuracoes > Aplicativos).");
}

// Salva (ou atualiza) o clientId/secret do app Olist do projeto.
export async function saveProjectOlistApp(projectId: string, clientId: string, clientSecret: string) {
  return prisma.projectOlistApp.upsert({
    where: { projectId },
    create: { projectId, clientId: clientId.trim(), clientSecret: clientSecret.trim() },
    update: { clientId: clientId.trim(), clientSecret: clientSecret.trim() }
  });
}

export function buildOlistAuthorizationUrl(clientId: string, state: string) {
  const url = new URL(OLIST_AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", olistRedirectUri());
  url.searchParams.set("scope", "openid");
  url.searchParams.set("state", state);
  // prompt=login forca LOGIN novo mesmo com sessao SSO viva no accounts.tiny.
  // As permissoes do app sao salvas "no momento do login" (doc oficial): sem
  // isso, reconectar com SSO ativo reaproveita o consentimento VELHO e mudanca
  // de permissao no painel nunca chega ao token (caso real 2026-08-03: escrita
  // seguia 403 apos habilitar incluir/editar, ate logar em janela anonima).
  url.searchParams.set("prompt", "login");
  return url.toString();
}

export async function exchangeOlistAuthorizationCode(code: string, projectId: string) {
  const { clientId, clientSecret } = await getOlistCredentials(projectId);
  const data = await requestToken({ grant_type: "authorization_code", code, redirect_uri: olistRedirectUri() }, clientId, clientSecret);
  await saveOlistTokens(projectId, data);
  return data;
}

export async function getOlistConnectionStatus(projectId: string) {
  const app = await getProjectOlistApp(projectId);
  const configured = Boolean(app?.clientId && app?.clientSecret);
  const hasTokens = Boolean(app?.accessToken && app?.refreshToken && app?.expiresAt);
  // Refresh do Keycloak expira em ~24h: passou, a conexao esta morta (reconectar).
  const refreshExpired = hasTokens && Boolean(app?.refreshTokenExpiresAt && app.refreshTokenExpiresAt.getTime() <= Date.now());
  const connected = hasTokens && !refreshExpired;
  return {
    connected,
    configured,
    accountName: app?.accountName ?? null,
    clientId: app?.clientId ?? null,
    expiresAt: app?.expiresAt ?? null,
    refreshTokenExpiresAt: app?.refreshTokenExpiresAt ?? null,
    refreshExpired,
    scope: app?.scope ?? null,
  };
}

const refreshPromises = new Map<string, Promise<string>>();

export async function getOlistAccessToken(projectId: string): Promise<string> {
  const app = await getProjectOlistApp(projectId);
  if (!app) throw new Error("App Olist deste projeto nao cadastrado.");
  if (!app.accessToken || !app.refreshToken || !app.expiresAt) {
    throw new Error("Olist deste projeto nao conectado. Conecte em Configuracoes.");
  }
  if (app.refreshTokenExpiresAt && app.refreshTokenExpiresAt.getTime() <= Date.now()) {
    throw new Error("Conexao Olist expirada. Reconecte em Configuracoes.");
  }
  if (app.expiresAt.getTime() - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
    return app.accessToken;
  }
  let promise = refreshPromises.get(projectId);
  if (!promise) {
    promise = refreshAccessToken(projectId, app.refreshToken).finally(() => {
      refreshPromises.delete(projectId);
    });
    refreshPromises.set(projectId, promise);
  }
  return promise;
}

// Forca um refresh do par de tokens (usado pelo cron keep-alive: o refresh do
// Keycloak expira em ~24h, entao renovar periodicamente mantem a conexao viva).
// Nunca lanca - retorna { ok, error? } para o cron logar sem derrubar o lote.
export async function refreshOlistTokens(projectId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const app = await getProjectOlistApp(projectId);
    if (!app?.refreshToken) return { ok: false, error: "Olist nao conectado." };
    if (app.refreshTokenExpiresAt && app.refreshTokenExpiresAt.getTime() <= Date.now()) {
      return { ok: false, error: "Conexao Olist expirada. Reconecte em Configuracoes." };
    }
    let promise = refreshPromises.get(projectId);
    if (!promise) {
      promise = refreshAccessToken(projectId, app.refreshToken).finally(() => {
        refreshPromises.delete(projectId);
      });
      refreshPromises.set(projectId, promise);
    }
    await promise;
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Erro desconhecido" };
  }
}

async function refreshAccessToken(projectId: string, refreshToken: string) {
  const { clientId, clientSecret } = await getOlistCredentials(projectId);
  const data = await requestToken({ grant_type: "refresh_token", refresh_token: refreshToken }, clientId, clientSecret);
  // O refresh token ROTACIONA: o novo par (access + refresh) SEMPRE e persistido.
  await saveOlistTokens(projectId, data);
  return data.access_token;
}

// Keycloak padrao: client_id e client_secret vao NO CORPO form-urlencoded (nao Basic).
async function requestToken(params: Record<string, string>, clientId: string, clientSecret: string): Promise<TokenResponse> {
  const response = await fetch(OLIST_TOKEN_URL, {
    signal: AbortSignal.timeout(30_000),
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json"
    },
    body: new URLSearchParams({ ...params, client_id: clientId, client_secret: clientSecret })
  });
  const text = await response.text();
  const data = safeJson(text);
  await logOlistCall("olist_oauth", OLIST_TOKEN_URL, { grant_type: params.grant_type }, redactTokens(data), response.ok ? "success" : "error", response.status);
  if (!response.ok) {
    throw new Error(`OAuth Olist falhou (HTTP ${response.status}): ${data?.error_description || data?.error || text.slice(0, 200)}`);
  }
  return data as TokenResponse;
}

export async function saveOlistTokens(projectId: string, data: TokenResponse): Promise<void> {
  // Defaults defensivos: access ~4h (14400s), refresh ~24h (86400s).
  const expiresAt = new Date(Date.now() + Math.max(60, (data.expires_in || 14400) - 60) * 1000);
  const refreshTokenExpiresAt = new Date(Date.now() + Math.max(60, (data.refresh_expires_in || 86400) - 60) * 1000);
  const tokenData = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt,
    refreshTokenExpiresAt,
    scope: data.scope || null,
  };
  await prisma.projectOlistApp.upsert({
    where: { projectId },
    create: { projectId, ...tokenData },
    update: tokenData,
  });
}

export type OlistFetchOptions = {
  method?: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  headers?: Record<string, string>;
};

export async function olistFetch<T = any>(path: string, options: OlistFetchOptions, projectId: string): Promise<OlistResponse<T>> {
  const url = new URL(path.startsWith("http") ? path : `${OLIST_API_BASE}${path}`);
  for (const [key, value] of Object.entries(options.query || {})) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const reading = ["GET", "HEAD"].includes((options.method || "GET").toUpperCase());
  // Se uma escrita ficou sem resposta, o ERP pode já ter aplicado a operação.
  const maxRetries = reading ? MAX_RETRIES : 0;
  let lastResponse: OlistResponse<T> = { ok: false, status: 0, body: {} as T };
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${await getOlistAccessToken(projectId)}`,
      ...options.headers
    };
    let payload: BodyInit | undefined;
    if (options.body !== undefined) {
      headers["content-type"] = headers["content-type"] || "application/json";
      payload = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    }

    let response: Response;
    let text: string;
    try {
      response = await fetch(url.toString(), { method: options.method || "GET", headers, body: payload, signal: AbortSignal.timeout(30_000) });
      text = await response.text();
    } catch (error) {
      if (attempt < maxRetries) {
        await sleep(backoffMs(attempt));
        continue;
      }
      const message = error instanceof Error ? error.message : "Erro de rede";
      await logOlistCall("olist_api", url.toString(), null, null, "error", null, message);
      return { ok: false, status: 0, body: { error: message } as T, ...(!reading && { unconfirmed: true }) };
    }

    const body = safeJson(text) as T;
    lastResponse = { ok: response.ok, status: response.status, body };
    // Um proxy pode devolver HTML com status 200. O cadastro precisa de
    // uma confirmação real. PUTs sem conteúdo (204) continuam válidos.
    if (response.ok && options.method?.toUpperCase() === "POST" && path === "/produtos" &&
        !(body as any)?.data?.id && !(body as any)?.id) {
      lastResponse.ok = false;
      lastResponse.unconfirmed = true;
    }
    if (!reading && (response.status >= 500 || response.status === 408)) {
      lastResponse.unconfirmed = true;
    }

    // Rate limit do Tiny varia por plano do cliente (60-240 req/min): honra o
    // Retry-After do 429 e cai no backoff exponencial nos demais casos.
    if (response.status === 429 || response.status >= 500) {
      if (attempt < maxRetries) {
        const retryAfter = Number(response.headers.get("retry-after"));
        if (!Number.isFinite(retryAfter) || retryAfter <= 30) {
          await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoffMs(attempt));
          continue;
        }
      }
    }

    await logOlistCall("olist_api", url.toString(), options.body ?? null, lastResponse.ok ? null : body, lastResponse.ok ? "success" : "error", response.status);
    return lastResponse;
  }
  return lastResponse;
}

// Best-effort: busca o nome da empresa/conta Tiny conectada e salva em accountName.
// NUNCA lanca (token valido = conectado). O GET /info pode devolver os dados na
// raiz ou aninhados em "data", e as chaves variam - trata todas defensivamente.
export async function fetchOlistAccountName(projectId: string): Promise<string | null> {
  try {
    const res = await olistFetch<any>("/info", {}, projectId);
    if (!res.ok) return null;
    const d = res.body?.data ?? res.body ?? {};
    const name = String(d?.fantasia || d?.razaoSocial || d?.nome || d?.email || "").trim() || null;
    if (name) {
      await prisma.projectOlistApp.update({ where: { projectId }, data: { accountName: name } });
    }
    return name;
  } catch {
    return null;
  }
}

function backoffMs(attempt: number) {
  return Math.min(8000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function logOlistCall(type: string, url: string, payload: unknown, response: unknown, status: string, statusCode?: number | null, error?: string) {
  try {
    await prisma.webhookLog.create({
      data: { type, url, direction: "outbound", payload: payload ? toJsonString(payload) : null, response: response ? toJsonString(response) : null, status, statusCode, error }
    });
  } catch {
    // Auditoria nunca derruba a chamada principal.
  }
}

function redactTokens(data: any) {
  if (!data || typeof data !== "object") return data;
  const clone = { ...data };
  if (clone.access_token) clone.access_token = "***";
  if (clone.refresh_token) clone.refresh_token = "***";
  if (clone.id_token) clone.id_token = "***";
  return clone;
}

function safeJson(text: string) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { text };
  }
}
