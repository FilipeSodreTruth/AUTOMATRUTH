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
const TOKEN_CREDENTIAL_SUFFIX = /(?:^|_)(?:auth|oauth|bearer|session)_token$/;
const AUTHENTICATION_CONTAINERS = new Set([
  "auth",
  "authentication",
  "auth_headers",
  "authentication_headers",
  "credentials"
]);
const SAFE_GENERIC_KEY_PARENTS = new Set(["query", "category"]);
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

export function isSensitiveCredentialField(
  key: string,
  value: unknown,
  parentPath: readonly string[] = []
): boolean {
  const normalized = normalizeEvidenceFieldKey(key);
  if (EXACT_CREDENTIAL_KEYS.has(normalized)) return true;
  if (STRONG_CREDENTIAL_SUFFIX.test(normalized)) return true;
  if (TOKEN_CREDENTIAL_SUFFIX.test(normalized) && isValueBearing(value)) return true;
  if (AUTHENTICATION_CONTAINERS.has(normalized) && isValueBearing(value)) return true;
  if (!GENERIC_CREDENTIAL_KEYS.has(normalized) || !isValueBearing(value)) return false;
  const parent = parentPath.at(-1);
  return normalized !== "key" || !parent || !SAFE_GENERIC_KEY_PARENTS.has(parent);
}

export function isForbiddenSalesField(key: string): boolean {
  return FORBIDDEN_SALES_KEYS.has(normalizeEvidenceFieldKey(key));
}

export function assertNoSensitiveFields(
  value: unknown,
  parentPath: readonly string[] = [],
  seen = new WeakSet<object>()
): void {
  if (!value || typeof value !== "object") return;
  if (seen.has(value)) throw new Error("Payload de evidencia circular.");
  seen.add(value);
  if (Array.isArray(value)) {
    for (const entry of value) assertNoSensitiveFields(entry, parentPath, seen);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveCredentialField(key, child, parentPath)) {
      throw new Error("Payload de evidencia contem credencial ou header de autenticacao.");
    }
    assertNoSensitiveFields(child, [...parentPath, normalizeEvidenceFieldKey(key)], seen);
  }
}

function sanitizeValue(
  value: unknown,
  parentPath: readonly string[],
  seen: WeakSet<object>
): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeValue(entry, parentPath, seen));
  }
  const clean: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveCredentialField(key, child, parentPath) || isForbiddenSalesField(key)) continue;
    clean[key] = sanitizeValue(
      child,
      [...parentPath, normalizeEvidenceFieldKey(key)],
      seen
    );
  }
  return clean;
}

export function sanitizeOfficialEvidence(value: unknown): unknown {
  const clean = sanitizeValue(value, [], new WeakSet<object>());
  assertNoSensitiveFields(clean);
  return clean;
}
