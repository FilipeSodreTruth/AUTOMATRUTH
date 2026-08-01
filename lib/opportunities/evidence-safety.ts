const EXACT_CREDENTIAL_KEYS = new Set([
  "authorization",
  "proxy_authorization",
  "cookie",
  "set_cookie",
  "access_token",
  "refresh_token",
  "id_token",
  "api_key",
  "client_secret",
  "client_assertion",
  "password",
  "private_key",
  "session_secret"
]);
const GENERIC_CREDENTIAL_KEYS = new Set(["token", "secret", "key"]);
const STRONG_CREDENTIAL_SUFFIX = /(?:^|_)(?:authorization|access_token|refresh_token|id_token|api_key|client_secret|client_assertion|password|private_key|session_secret)$/;
const FORBIDDEN_SALES_KEYS = new Set([
  "sold_quantity",
  "soldquantity",
  "monthly_sales",
  "monthlysales",
  "sales_estimate",
  "salesestimate",
  "sales_estimates",
  "salesestimates"
]);

export function normalizeEvidenceFieldKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function isValueBearing(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

export function isSensitiveCredentialField(key: string, value: unknown): boolean {
  const normalized = normalizeEvidenceFieldKey(key);
  if (EXACT_CREDENTIAL_KEYS.has(normalized)) return true;
  if (STRONG_CREDENTIAL_SUFFIX.test(normalized)) return true;
  return GENERIC_CREDENTIAL_KEYS.has(normalized) && isValueBearing(value);
}

export function isForbiddenSalesField(key: string): boolean {
  return FORBIDDEN_SALES_KEYS.has(normalizeEvidenceFieldKey(key));
}

export function assertNoSensitiveFields(value: unknown, seen = new WeakSet<object>()): void {
  if (!value || typeof value !== "object") return;
  if (seen.has(value)) throw new Error("Payload de evidencia circular.");
  seen.add(value);
  if (Array.isArray(value)) {
    for (const entry of value) assertNoSensitiveFields(entry, seen);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveCredentialField(key, child)) {
      throw new Error("Payload de evidencia contem credencial ou header de autenticacao.");
    }
    assertNoSensitiveFields(child, seen);
  }
}

export function sanitizeOfficialEvidence(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) return value.map((entry) => sanitizeOfficialEvidence(entry, seen));
  const clean: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveCredentialField(key, child) || isForbiddenSalesField(key)) continue;
    clean[key] = sanitizeOfficialEvidence(child, seen);
  }
  assertNoSensitiveFields(clean);
  return clean;
}
