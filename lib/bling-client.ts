import { prisma } from "@/lib/prisma";
import { toJsonString } from "@/lib/json";

// Cliente da API v3 do Bling (OAuth 2.0 authorization code + refresh).
// Espelha o padrao do meli-client: guarda o token em BlingCredential e
// renova sozinho. Token de acesso do Bling dura ~6h; refresh renova.
const BLING_API_BASE = "https://api.bling.com.br/Api/v3";
const BLING_AUTH_URL = "https://www.bling.com.br/Api/v3/oauth/authorize";
const BLING_TOKEN_URL = "https://www.bling.com.br/Api/v3/oauth/token";
const TOKEN_REFRESH_MARGIN_MS = 120_000;
const MAX_RETRIES = 3;

export type BlingResponse<T = any> = {
  ok: boolean;
  status: number;
  body: T;
};

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type?: string;
  scope?: string;
};

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Variavel de ambiente ${name} nao configurada.`);
  return value;
}

export function blingRedirectUri() {
  return (
    process.env.BLING_REDIRECT_URI ||
    `${process.env.APP_BASE_URL || "http://localhost:3000"}/api/bling/oauth/callback`
  );
}

export function buildBlingAuthorizationUrl(state = "automatruth") {
  const url = new URL(BLING_AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", requiredEnv("BLING_CLIENT_ID"));
  url.searchParams.set("redirect_uri", blingRedirectUri());
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeBlingAuthorizationCode(code: string) {
  const data = await requestToken({ grant_type: "authorization_code", code, redirect_uri: blingRedirectUri() });
  await saveTokens(data);
  return data;
}

export async function getBlingConnectionStatus() {
  const credential = await prisma.blingCredential.findUnique({ where: { id: "default" } });
  if (!credential) return { connected: false as const };
  return { connected: true as const, expiresAt: credential.expiresAt, scope: credential.scope };
}

let refreshPromise: Promise<string> | null = null;

export async function getBlingAccessToken(): Promise<string> {
  const credential = await prisma.blingCredential.findUnique({ where: { id: "default" } });
  if (!credential) {
    throw new Error("Bling nao conectado. Abra /api/bling/oauth/start para autorizar.");
  }
  if (credential.expiresAt.getTime() - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
    return credential.accessToken;
  }
  if (!refreshPromise) {
    refreshPromise = refreshAccessToken(credential.refreshToken).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function refreshAccessToken(refreshToken: string) {
  const data = await requestToken({ grant_type: "refresh_token", refresh_token: refreshToken });
  await saveTokens(data);
  return data.access_token;
}

// Bling usa HTTP Basic com base64(client_id:client_secret) e corpo form-urlencoded.
async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
  const basic = Buffer.from(`${requiredEnv("BLING_CLIENT_ID")}:${requiredEnv("BLING_CLIENT_SECRET")}`).toString("base64");
  const response = await fetch(BLING_TOKEN_URL, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
      authorization: `Basic ${basic}`
    },
    body: new URLSearchParams(params)
  });
  const text = await response.text();
  const data = safeJson(text);
  await logBlingCall("bling_oauth", BLING_TOKEN_URL, { grant_type: params.grant_type }, redactTokens(data), response.ok ? "success" : "error", response.status);
  if (!response.ok) {
    throw new Error(`OAuth Bling falhou (HTTP ${response.status}): ${data?.error?.description || data?.error || text.slice(0, 200)}`);
  }
  return data as TokenResponse;
}

async function saveTokens(data: TokenResponse) {
  const expiresAt = new Date(Date.now() + Math.max(60, (data.expires_in || 21600) - 60) * 1000);
  const values = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt,
    scope: data.scope || null
  };
  await prisma.blingCredential.upsert({
    where: { id: "default" },
    create: { id: "default", ...values },
    update: values
  });
}

export type BlingFetchOptions = {
  method?: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  headers?: Record<string, string>;
};

export async function blingFetch<T = any>(path: string, options: BlingFetchOptions = {}): Promise<BlingResponse<T>> {
  const url = new URL(path.startsWith("http") ? path : `${BLING_API_BASE}${path}`);
  for (const [key, value] of Object.entries(options.query || {})) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  let lastResponse: BlingResponse<T> = { ok: false, status: 0, body: {} as T };
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${await getBlingAccessToken()}`,
      ...options.headers
    };
    let payload: BodyInit | undefined;
    if (options.body !== undefined) {
      headers["content-type"] = headers["content-type"] || "application/json";
      payload = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await fetch(url.toString(), { method: options.method || "GET", headers, body: payload });
    } catch (error) {
      if (attempt < MAX_RETRIES) {
        await sleep(backoffMs(attempt));
        continue;
      }
      const message = error instanceof Error ? error.message : "Erro de rede";
      await logBlingCall("bling_api", url.toString(), null, null, "error", null, message);
      return { ok: false, status: 0, body: { error: message } as T };
    }

    const text = await response.text();
    const body = safeJson(text) as T;
    lastResponse = { ok: response.ok, status: response.status, body };

    if (response.status === 429 || response.status >= 500) {
      if (attempt < MAX_RETRIES) {
        const retryAfter = Number(response.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoffMs(attempt));
        continue;
      }
    }

    await logBlingCall("bling_api", url.toString(), options.body ?? null, response.ok ? null : body, response.ok ? "success" : "error", response.status);
    return lastResponse;
  }
  return lastResponse;
}

function backoffMs(attempt: number) {
  return Math.min(8000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

function sleep(ms: number) {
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
