import { prisma } from "@/lib/prisma";
import { toJsonString } from "@/lib/json";

const ML_API_BASE = "https://api.mercadolibre.com";
const ML_AUTH_URL = "https://auth.mercadolivre.com.br/authorization";
const MAX_CONCURRENT_REQUESTS = 2;
const MAX_RETRIES = 3;
const TOKEN_REFRESH_MARGIN_MS = 120_000;

export type MeliResponse<T = any> = {
  ok: boolean;
  status: number;
  body: T;
};

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope?: string;
  user_id?: number | string;
};

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Variavel de ambiente ${name} nao configurada.`);
  return value;
}

export function mlRedirectUri() {
  return (
    process.env.ML_REDIRECT_URI ||
    `${process.env.APP_BASE_URL || "http://localhost:3000"}/api/ml/oauth/callback`
  );
}

export function buildAuthorizationUrl() {
  const url = new URL(ML_AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", requiredEnv("ML_CLIENT_ID"));
  url.searchParams.set("redirect_uri", mlRedirectUri());
  return url.toString();
}

export async function exchangeAuthorizationCode(code: string) {
  const data = await requestToken({
    grant_type: "authorization_code",
    code,
    redirect_uri: mlRedirectUri()
  });
  await saveTokens(data);
  return data;
}

export async function getMlConnectionStatus() {
  const credential = await prisma.mlCredential.findUnique({ where: { id: "default" } });
  if (!credential) return { connected: false as const };
  return {
    connected: true as const,
    expiresAt: credential.expiresAt,
    mlUserId: credential.mlUserId,
    scope: credential.scope
  };
}

let refreshPromise: Promise<string> | null = null;

export async function getAccessToken(): Promise<string> {
  const credential = await prisma.mlCredential.findUnique({ where: { id: "default" } });
  if (!credential) {
    throw new Error("Mercado Livre nao conectado. Abra /api/ml/oauth/start para autorizar.");
  }
  if (credential.expiresAt.getTime() - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
    return credential.accessToken;
  }
  // O refresh token do ML e de uso unico: single-flight para nunca consumir o mesmo token duas vezes.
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

async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
  const body = new URLSearchParams({
    client_id: requiredEnv("ML_CLIENT_ID"),
    client_secret: requiredEnv("ML_CLIENT_SECRET"),
    ...params
  });
  const response = await fetch(`${ML_API_BASE}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body
  });
  const text = await response.text();
  const data = safeJson(text);
  await logMlCall("ml_oauth", `${ML_API_BASE}/oauth/token`, { grant_type: params.grant_type }, redactTokens(data), response.ok ? "success" : "error", response.status);
  if (!response.ok) {
    throw new Error(`OAuth Mercado Livre falhou (HTTP ${response.status}): ${data?.message || data?.error || text.slice(0, 200)}`);
  }
  return data as TokenResponse;
}

async function saveTokens(data: TokenResponse) {
  const expiresAt = new Date(Date.now() + Math.max(60, data.expires_in - 60) * 1000);
  const values = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt,
    scope: data.scope || null,
    mlUserId: data.user_id !== undefined ? String(data.user_id) : null
  };
  await prisma.mlCredential.upsert({
    where: { id: "default" },
    create: { id: "default", ...values },
    update: values
  });
}

// --- Fila com concorrencia limitada + retry com backoff ---

let activeRequests = 0;
const waitQueue: Array<() => void> = [];

async function acquireSlot() {
  if (activeRequests < MAX_CONCURRENT_REQUESTS) {
    activeRequests++;
    return;
  }
  await new Promise<void>((resolve) => waitQueue.push(resolve));
}

function releaseSlot() {
  const next = waitQueue.shift();
  if (next) next();
  else activeRequests--;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type MeliFetchOptions = {
  query?: Record<string, string | number | boolean | undefined | null>;
  auth?: boolean;
};

export async function meliFetch<T = any>(path: string, options: MeliFetchOptions = {}): Promise<MeliResponse<T>> {
  const url = new URL(path.startsWith("http") ? path : `${ML_API_BASE}${path}`);
  for (const [key, value] of Object.entries(options.query || {})) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  await acquireSlot();
  try {
    let lastResponse: MeliResponse<T> = { ok: false, status: 0, body: {} as T };
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const headers: Record<string, string> = { accept: "application/json" };
      if (options.auth !== false) {
        headers.authorization = `Bearer ${await getAccessToken()}`;
      }
      let response: Response;
      try {
        response = await fetch(url.toString(), { headers });
      } catch (error) {
        if (attempt < MAX_RETRIES) {
          await sleep(backoffMs(attempt));
          continue;
        }
        const message = error instanceof Error ? error.message : "Erro de rede";
        await logMlCall("ml_api", url.toString(), null, null, "error", null, message);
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

      await logMlCall("ml_api", url.toString(), null, response.ok ? null : body, response.ok ? "success" : "error", response.status);
      return lastResponse;
    }
    return lastResponse;
  } finally {
    releaseSlot();
  }
}

function backoffMs(attempt: number) {
  return Math.min(8000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

// --- Cache simples em memoria para consultas estaveis (categoria, taxas) ---

const memoryCache = new Map<string, { expiresAt: number; value: MeliResponse }>();

export async function meliFetchCached<T = any>(path: string, options: MeliFetchOptions = {}, ttlMs = 10 * 60_000): Promise<MeliResponse<T>> {
  const key = `${path}?${toJsonString(options.query) || ""}`;
  const cached = memoryCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value as MeliResponse<T>;
  }
  const result = await meliFetch<T>(path, options);
  if (result.ok) {
    memoryCache.set(key, { expiresAt: Date.now() + ttlMs, value: result });
  }
  return result;
}

async function logMlCall(type: string, url: string, payload: unknown, response: unknown, status: string, statusCode?: number | null, error?: string) {
  try {
    await prisma.webhookLog.create({
      data: {
        type,
        url,
        direction: "outbound",
        payload: payload ? toJsonString(payload) : null,
        response: response ? toJsonString(response) : null,
        status,
        statusCode,
        error
      }
    });
  } catch {
    // Auditoria nunca deve derrubar a chamada principal.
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
