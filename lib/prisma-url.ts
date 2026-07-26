const DEFAULT_PRODUCTION_CONNECTION_LIMIT = 5;
const DEFAULT_PRODUCTION_POOL_TIMEOUT_SECONDS = 30;

export function withProductionPoolDefaults(databaseUrl: string | undefined, isProduction: boolean) {
  if (!databaseUrl || !isProduction) return databaseUrl;

  const url = new URL(databaseUrl);
  if (!url.searchParams.has("connection_limit")) {
    url.searchParams.set("connection_limit", String(DEFAULT_PRODUCTION_CONNECTION_LIMIT));
  }
  if (!url.searchParams.has("pool_timeout")) {
    url.searchParams.set("pool_timeout", String(DEFAULT_PRODUCTION_POOL_TIMEOUT_SECONDS));
  }
  if (!url.searchParams.has("sslmode")) {
    url.searchParams.set("sslmode", "require");
  }

  return url.toString();
}
