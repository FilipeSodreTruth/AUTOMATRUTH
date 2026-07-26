const MIN_PRODUCTION_CONNECTION_LIMIT = 5;
const MIN_PRODUCTION_POOL_TIMEOUT_SECONDS = 30;

export function withProductionPoolDefaults(databaseUrl: string | undefined, isProduction: boolean) {
  if (!databaseUrl || !isProduction) return databaseUrl;

  const url = new URL(databaseUrl);
  const connectionLimit = Number(url.searchParams.get("connection_limit"));
  const poolTimeout = Number(url.searchParams.get("pool_timeout"));

  if (!Number.isFinite(connectionLimit) || connectionLimit < MIN_PRODUCTION_CONNECTION_LIMIT) {
    url.searchParams.set("connection_limit", String(MIN_PRODUCTION_CONNECTION_LIMIT));
  }
  if (!Number.isFinite(poolTimeout) || poolTimeout < MIN_PRODUCTION_POOL_TIMEOUT_SECONDS) {
    url.searchParams.set("pool_timeout", String(MIN_PRODUCTION_POOL_TIMEOUT_SECONDS));
  }

  return url.toString();
}
