import { prisma } from "@/lib/prisma";
import { toJsonString } from "@/lib/json";

// Cliente da API v3 do Bling (OAuth 2.0) POR PROJETO: cada projeto cadastra o
// proprio app (clientId/secret) em ProjectBlingApp e conecta via OAuth. Token
// de acesso dura ~6h; o refresh renova sozinho. Espelha o padrao do meli-client.
const BLING_API_BASE = "https://api.bling.com.br/Api/v3";
const BLING_AUTH_URL = "https://www.bling.com.br/Api/v3/oauth/authorize";
const BLING_TOKEN_URL = "https://www.bling.com.br/Api/v3/oauth/token";
const TOKEN_REFRESH_MARGIN_MS = 120_000;
const MAX_RETRIES = 3;

export type BlingResponse<T = any> = {
  ok: boolean;
  status: number;
  body: T;
  unconfirmed?: boolean;
};

export class BlingClientError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryable: boolean,
    readonly globalUnavailable: boolean,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "BlingClientError";
  }
}

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type?: string;
  scope?: string;
};

export function blingRedirectUri() {
  return (
    process.env.BLING_REDIRECT_URI ||
    `${process.env.APP_BASE_URL || "http://localhost:3000"}/api/bling/oauth/callback`
  );
}

export async function getProjectBlingApp(projectId: string) {
  return prisma.projectBlingApp.findUnique({ where: { projectId } });
}

// Resolve as credenciais do app Bling de um projeto: app PROPRIO se o projeto
// cadastrou clientId+secret; senao o app UNICO da empresa (env). Erro se nenhum.
export async function getBlingCredentials(projectId: string): Promise<{ clientId: string; clientSecret: string }> {
  const app = await getProjectBlingApp(projectId);
  if (app?.clientId && app?.clientSecret) {
    return { clientId: app.clientId, clientSecret: app.clientSecret };
  }
  const clientId = process.env.BLING_CLIENT_ID || "";
  const clientSecret = process.env.BLING_CLIENT_SECRET || "";
  if (clientId && clientSecret) return { clientId, clientSecret };
  throw new Error("App Bling da empresa nao configurado (defina BLING_CLIENT_ID e BLING_CLIENT_SECRET).");
}

// Salva (ou atualiza) o clientId/secret do app Bling do projeto.
export async function saveProjectBlingApp(projectId: string, clientId: string, clientSecret: string) {
  return prisma.projectBlingApp.upsert({
    where: { projectId },
    create: { projectId, clientId: clientId.trim(), clientSecret: clientSecret.trim() },
    update: { clientId: clientId.trim(), clientSecret: clientSecret.trim() }
  });
}

export function buildBlingAuthorizationUrl(clientId: string, state: string) {
  const url = new URL(BLING_AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", blingRedirectUri());
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeBlingAuthorizationCode(code: string, projectId: string) {
  const { clientId, clientSecret } = await getBlingCredentials(projectId);
  const data = await requestToken({ grant_type: "authorization_code", code, redirect_uri: blingRedirectUri() }, clientId, clientSecret);
  await saveBlingTokens(projectId, data);
  return data;
}

export async function getBlingConnectionStatus(projectId: string) {
  const app = await getProjectBlingApp(projectId);
  const companyAppAvailable = Boolean(process.env.BLING_CLIENT_ID && process.env.BLING_CLIENT_SECRET);
  const hasOwnApp = Boolean(app?.clientId && app?.clientSecret);
  const mode: "own" | "company" = hasOwnApp ? "own" : "company";
  const connected = Boolean(app?.accessToken && app?.refreshToken && app?.expiresAt);
  const configured = hasOwnApp || companyAppAvailable;
  return {
    connected,
    configured,
    mode,
    companyAppAvailable,
    accountName: app?.accountName ?? null,
    clientId: app?.clientId ?? null,
    expiresAt: app?.expiresAt ?? null,
    scope: app?.scope ?? null,
  };
}

const refreshPromises = new Map<string, Promise<string>>();

export async function getBlingAccessToken(projectId: string): Promise<string> {
  const app = await getProjectBlingApp(projectId);
  if (!app) throw new Error("App Bling deste projeto nao cadastrado.");
  if (!app.accessToken || !app.refreshToken || !app.expiresAt) {
    throw new Error("Bling deste projeto nao conectado. Conecte em Configuracoes.");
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

async function refreshAccessToken(projectId: string, refreshToken: string) {
  const { clientId, clientSecret } = await getBlingCredentials(projectId);
  const data = await requestToken({ grant_type: "refresh_token", refresh_token: refreshToken }, clientId, clientSecret);
  await saveBlingTokens(projectId, data);
  return data.access_token;
}

// Bling usa HTTP Basic com base64(client_id:client_secret) e corpo form-urlencoded.
async function requestToken(params: Record<string, string>, clientId: string, clientSecret: string): Promise<TokenResponse> {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  let response: Response;
  try {
    response = await fetch(BLING_TOKEN_URL, {
      signal: AbortSignal.timeout(30_000),
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
        authorization: `Basic ${basic}`
      },
      body: new URLSearchParams(params)
    });
  } catch (error) {
    throw new BlingClientError(
      error instanceof Error
        ? `OAuth Bling falhou antes da resposta: ${error.message}`
        : "OAuth Bling falhou antes da resposta.",
      null,
      true,
      true,
      { cause: error }
    );
  }
  const text = await response.text();
  const data = safeJson(text);
  await logBlingCall("bling_oauth", BLING_TOKEN_URL, { grant_type: params.grant_type }, redactTokens(data), response.ok ? "success" : "error", response.status);
  if (!response.ok) {
    const retryable =
      response.status === 429 || response.status >= 500;
    throw new BlingClientError(
      `OAuth Bling falhou (HTTP ${response.status}): ${data?.error?.description || data?.error || text.slice(0, 200)}`,
      response.status,
      retryable,
      retryable
    );
  }
  return data as TokenResponse;
}

export async function saveBlingTokens(projectId: string, data: TokenResponse): Promise<void> {
  const expiresAt = new Date(Date.now() + Math.max(60, (data.expires_in || 21600) - 60) * 1000);
  const tokenData = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt,
    scope: data.scope || null,
  };
  await prisma.projectBlingApp.upsert({
    where: { projectId },
    create: { projectId, ...tokenData },
    update: tokenData,
  });
}

export type BlingFetchOptions = {
  method?: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  headers?: Record<string, string>;
  retry?: boolean;
  timeoutMs?: number;
  auditPayload?: unknown;
};

// O Bling compartilha o limite de três chamadas por segundo entre endpoints.
// Reavalia após a espera para que chamadas concorrentes não larguem juntas.
const nextCall = new Map<string, number>();
async function waitForBling(projectId: string) {
  for (;;) {
    const now = Date.now();
    const delay = (nextCall.get(projectId) ?? 0) - now;
    if (delay <= 0) {
      nextCall.set(projectId, now + 360);
      return;
    }
    await sleep(delay);
  }
}

export async function blingFetch<T = any>(path: string, options: BlingFetchOptions, projectId: string): Promise<BlingResponse<T>> {
  const url = new URL(path.startsWith("http") ? path : `${BLING_API_BASE}${path}`);
  for (const [key, value] of Object.entries(options.query || {})) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const reading = ["GET", "HEAD"].includes((options.method || "GET").toUpperCase());
  // Se uma escrita ficou sem resposta, o ERP pode já ter aplicado a operação.
  const maxRetries = reading && options.retry !== false ? MAX_RETRIES : 0;
  let lastResponse: BlingResponse<T> = { ok: false, status: 0, body: {} as T };
  const auditPayload = options.auditPayload === undefined
    ? options.body ?? null
    : options.auditPayload;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${await getBlingAccessToken(projectId)}`,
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
      await waitForBling(projectId);
      response = await fetch(url.toString(), {
        method: options.method || "GET",
        headers,
        body: payload,
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000)
      });
      text = await response.text();
    } catch (error) {
      if (attempt < maxRetries) {
        await sleep(backoffMs(attempt));
        continue;
      }
      const message = error instanceof Error ? error.message : "Erro de rede";
      await logBlingCall(
        "bling_api",
        url.toString(),
        auditPayload,
        null,
        "error",
        null,
        message
      );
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

    if (response.status === 429 || response.status >= 500) {
      if (attempt < maxRetries) {
        const retryAfter = Number(response.headers.get("retry-after"));
        if (!Number.isFinite(retryAfter) || retryAfter <= 30) {
          await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoffMs(attempt));
          continue;
        }
      }
    }

    await logBlingCall("bling_api", url.toString(), auditPayload, lastResponse.ok ? null : body, lastResponse.ok ? "success" : "error", response.status);
    return lastResponse;
  }
  return lastResponse;
}

// Best-effort: busca o nome da empresa/conta Bling conectada e salva em accountName.
// NUNCA lanca (token valido = conectado). O endpoint da conta no Bling v3 pode variar
// conforme o escopo — se falhar (403/404/rede), retorna null e a UI mostra so "Conectado".
export async function fetchBlingAccountName(projectId: string): Promise<string | null> {
  try {
    const res = await blingFetch<{ data?: { nome?: string; fantasia?: string; email?: string } }>("/empresas/me", {}, projectId);
    const d = res.ok ? res.body?.data : undefined;
    const name = (d?.fantasia || d?.nome || d?.email || "").trim() || null;
    if (name) {
      await prisma.projectBlingApp.update({ where: { projectId }, data: { accountName: name } });
    }
    return name;
  } catch {
    return null;
  }
}

function backoffMs(attempt: number) {
  return Math.min(8000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function logBlingCall(type: string, url: string, payload: unknown, response: unknown, status: string, statusCode?: number | null, error?: string) {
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
  return clone;
}

function safeJson(text: string) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { text };
  }
}
