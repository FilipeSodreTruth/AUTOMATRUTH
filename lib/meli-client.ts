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
  errorType?: "body_too_large" | "aborted";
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
type RequestWaiter = {
  grant: () => void;
  cancel: () => void;
};
const waitQueue: RequestWaiter[] = [];

async function acquireSlot(signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  if (activeRequests < MAX_CONCURRENT_REQUESTS) {
    activeRequests++;
    return true;
  }
  return new Promise<boolean>((resolve) => {
    let waiter: RequestWaiter;
    const cleanup = () => signal?.removeEventListener("abort", waiter.cancel);
    waiter = {
      grant: () => {
        cleanup();
        resolve(true);
      },
      cancel: () => {
        const index = waitQueue.indexOf(waiter);
        if (index >= 0) waitQueue.splice(index, 1);
        cleanup();
        resolve(false);
      }
    };
    signal?.addEventListener("abort", waiter.cancel, { once: true });
    waitQueue.push(waiter);
  });
}

function releaseSlot() {
  const next = waitQueue.shift();
  if (next) next.grant();
  else activeRequests--;
}

function abortedResponse<T>(status = 0): MeliResponse<T> {
  return { ok: false, status, body: { error: "aborted" } as T, errorType: "aborted" };
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (completed: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(completed);
    };
    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(true), ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForValueOrAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<{ aborted: true } | { aborted: false; value: T }> {
  if (!signal) return promise.then((value) => ({ aborted: false, value }));
  if (signal.aborted) return Promise.resolve({ aborted: true });
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener("abort", onAbort);
      resolve({ aborted: true });
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve({ aborted: false, value });
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );
  });
}

export type MeliFetchOptions = {
  query?: Record<string, string | number | boolean | undefined | null>;
  auth?: boolean;
  signal?: AbortSignal;
  maxResponseBytes?: number;
};

class ResponseBodyTooLargeError extends Error {}

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // O cancelamento e apenas uma salvaguarda de recursos.
  }
}

async function boundedResponseText(response: Response, maxResponseBytes?: number): Promise<string> {
  if (maxResponseBytes === undefined) return response.text();
  if (!Number.isInteger(maxResponseBytes) || maxResponseBytes <= 0) {
    throw new Error("Limite de resposta invalido.");
  }
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
    await cancelBody(response);
    throw new ResponseBodyTooLargeError();
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxResponseBytes) {
        await reader.cancel();
        throw new ResponseBodyTooLargeError();
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

export async function meliFetch<T = any>(path: string, options: MeliFetchOptions = {}): Promise<MeliResponse<T>> {
  const url = new URL(path.startsWith("http") ? path : `${ML_API_BASE}${path}`);
  for (const [key, value] of Object.entries(options.query || {})) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const acquired = await acquireSlot(options.signal);
  if (!acquired) {
    return abortedResponse<T>();
  }
  try {
    let lastResponse: MeliResponse<T> = { ok: false, status: 0, body: {} as T };
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (options.signal?.aborted) return abortedResponse<T>();
      const headers: Record<string, string> = { accept: "application/json" };
      if (options.auth !== false) {
        const accessToken = await waitForValueOrAbort(getAccessToken(), options.signal);
        if (accessToken.aborted) return abortedResponse<T>();
        headers.authorization = `Bearer ${accessToken.value}`;
      }
      if (options.signal?.aborted) return abortedResponse<T>();
      let response: Response;
      try {
        const requestInit: RequestInit = { headers };
        if (options.signal) requestInit.signal = options.signal;
        response = await fetch(url.toString(), requestInit);
      } catch (error) {
        if (options.signal?.aborted) {
          return abortedResponse<T>();
        }
        if (attempt < MAX_RETRIES) {
          if (!await abortableSleep(backoffMs(attempt), options.signal)) return abortedResponse<T>();
          continue;
        }
        const message = error instanceof Error ? error.message : "Erro de rede";
        const audit = await waitForValueOrAbort(
          logMlCall("ml_api", url.toString(), null, null, "error", null, message),
          options.signal
        );
        if (audit.aborted) return abortedResponse<T>();
        return { ok: false, status: 0, body: { error: message } as T };
      }

      let text: string;
      try {
        text = await boundedResponseText(response, options.maxResponseBytes);
      } catch (error) {
        if (error instanceof ResponseBodyTooLargeError) {
          return {
            ok: false,
            status: response.status,
            body: { error: "response_body_too_large" } as T,
            errorType: "body_too_large"
          };
        }
        if (options.signal?.aborted) {
          return abortedResponse<T>(response.status);
        }
        if (attempt < MAX_RETRIES) {
          if (!await abortableSleep(backoffMs(attempt), options.signal)) {
            return abortedResponse<T>(response.status);
          }
          continue;
        }
        return { ok: false, status: response.status, body: { error: "response_read_failed" } as T };
      }
      const body = safeJson(text) as T;
      lastResponse = { ok: response.ok, status: response.status, body };
      if (options.signal?.aborted) return abortedResponse<T>(response.status);

      if (response.status === 429 || response.status >= 500) {
        if (attempt < MAX_RETRIES) {
          const retryAfter = Number(response.headers.get("retry-after"));
          const retryDelay = Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : backoffMs(attempt);
          if (!await abortableSleep(retryDelay, options.signal)) {
            return abortedResponse<T>(response.status);
          }
          continue;
        }
      }

      if (options.signal?.aborted) return abortedResponse<T>(response.status);
      const audit = await waitForValueOrAbort(
        logMlCall("ml_api", url.toString(), null, response.ok ? null : body, response.ok ? "success" : "error", response.status),
        options.signal
      );
      if (audit.aborted) return abortedResponse<T>(response.status);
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
