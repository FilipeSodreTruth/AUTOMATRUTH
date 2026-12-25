// Tokens HMAC-SHA256 assinados, usando apenas Web Crypto (funciona no
// middleware edge e no runtime Node). Formato: base64url(json).base64url(hmac).

export type TokenPayload = {
  scope: "portal" | "review" | "session" | "extension" | "extension_pricing_competitors" | "extension_opportunity_research" | "extension_pricing_simulation" | "robot" | "oauth_state";
  version?: number;
  sub?: string; // userId (dono), usado pelo robo de imagens
  projectId?: string; // projeto alvo, usado pelo robo de imagens
  productReviewId?: string;
  flowId?: string;
  batchId?: string;
  itemId?: string;
  photoEvidenceHash?: string;
  profileConfirmationHash?: string;
  prerequisiteHash?: string;
  competitorMode?: "select" | "refresh";
  exp: number; // epoch em segundos
};

export const AUTH_TOKEN_VERSION = 1;

// Contas removidas em 2026-10-26. Excluir o usuario nao invalida um token HMAC
// ja emitido: middleware e robos tambem precisam recusa-lo. IDs sao imutaveis;
// recriar um acesso com o mesmo email gera outro ID. Sem dados pessoais aqui.
const REVOKED_USER_IDS = new Set([
  "cmr4yta8m000yvr2oc7rykbn4",
  "cmrmh7wbt02zk48c48e36efh0",
  "cmu5m31h2008m13h0rzwai9vw",
  "cmr4ynt0i000gvr2oqzez2nr4",
]);

function secret() {
  const value = process.env.AUTH_SECRET || "";
  if (!value) throw new Error("Defina AUTH_SECRET no ambiente (segredo proprio de sessao - nao reuse chaves de API).");
  return value;
}

async function hmacKey() {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify"
  ]);
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function signToken(payload: TokenPayload) {
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(), new TextEncoder().encode(body));
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function verifyToken(token: string): Promise<TokenPayload | null> {
  try {
    const [body, signature] = String(token || "").split(".");
    if (!body || !signature) return null;
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(),
      fromBase64Url(signature) as unknown as ArrayBuffer,
      new TextEncoder().encode(body)
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as TokenPayload;
    if (!payload?.exp || payload.exp * 1000 < Date.now()) return null;
    if (payload.sub && REVOKED_USER_IDS.has(payload.sub)) return null;
    return payload;
  } catch {
    return null;
  }
}

export const SESSION_COOKIE = "automatruth_session";
