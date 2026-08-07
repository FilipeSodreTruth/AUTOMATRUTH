// Ponte em memoria entre a aba da extensao (que captura concorrentes numa
// busca do Mercado Livre) e a aba do simulador (modal React efemero, sem
// pagina server-rendered pra dar poll via reload). Nunca toca o banco - o
// simulador promete "nada persiste", e o site roda como processo Node
// persistente (Docker/EasyPanel, nao serverless), entao um Map em memoria
// sobrevive entre requests do mesmo processo. Mesmo padrao de singleton via
// globalThis que lib/prisma.ts usa pra sobreviver a hot-reload em dev.

export type RawCompetitorCard = Record<string, unknown>;

type CacheEntry = { competitors: RawCompetitorCard[]; capturedAt: number };

const CACHE_TTL_MS = 15 * 60 * 1000; // mesmo TTL do token extension_pricing_simulation

const globalForCache = globalThis as unknown as {
  mlSimulationCompetitorCache?: Map<string, CacheEntry>;
};
const cache = globalForCache.mlSimulationCompetitorCache ?? new Map<string, CacheEntry>();
globalForCache.mlSimulationCompetitorCache = cache;

export function setCapturedCompetitors(flowId: string, competitors: RawCompetitorCard[]): void {
  cache.set(flowId, { competitors, capturedAt: Date.now() });
}

export function getCapturedCompetitors(flowId: string): RawCompetitorCard[] | null {
  const entry = cache.get(flowId);
  if (!entry) return null;
  if (Date.now() - entry.capturedAt > CACHE_TTL_MS) {
    cache.delete(flowId);
    return null;
  }
  return entry.competitors;
}
