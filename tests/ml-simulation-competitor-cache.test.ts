import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("cache de concorrentes do simulador (em memória)", () => {
  beforeEach(() => {
    delete (globalThis as typeof globalThis & { mlSimulationCompetitorCache?: unknown }).mlSimulationCompetitorCache;
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    delete (globalThis as typeof globalThis & { mlSimulationCompetitorCache?: unknown }).mlSimulationCompetitorCache;
    vi.useRealTimers();
  });

  it("retorna null pra um flowId nunca gravado", async () => {
    const { getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");

    expect(getCapturedCompetitors("flow-inexistente")).toBeNull();
  });

  it("grava e le de volta os mesmos competitors", async () => {
    const { setCapturedCompetitors, getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");
    const competitors = [{ id: "MLB1", price: 99.9 }];

    setCapturedCompetitors("flow-1", competitors);

    expect(getCapturedCompetitors("flow-1")).toEqual(competitors);
  });

  it("expira depois do TTL (15min)", async () => {
    const { setCapturedCompetitors, getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");
    setCapturedCompetitors("flow-2", [{ id: "MLB2", price: 50 }]);

    vi.advanceTimersByTime(15 * 60 * 1000 + 1);

    expect(getCapturedCompetitors("flow-2")).toBeNull();
  });

  it("nao expira um pouco antes do TTL", async () => {
    const { setCapturedCompetitors, getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");
    setCapturedCompetitors("flow-3", [{ id: "MLB3", price: 10 }]);

    vi.advanceTimersByTime(15 * 60 * 1000 - 1000);

    expect(getCapturedCompetitors("flow-3")).not.toBeNull();
  });

  it("varre e remove uma entrada expirada de OUTRO flowId ao gravar uma nova (sem precisar reler a antiga)", async () => {
    const { setCapturedCompetitors, getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");

    setCapturedCompetitors("flow-old", [{ id: "MLB-OLD", price: 20 }]);
    vi.advanceTimersByTime(15 * 60 * 1000 + 1);

    // Grava um flowId novo sem nunca reler "flow-old" - o sweep no write
    // deve remover a entrada expirada mesmo assim (happy path do polling
    // real: quem le uma vez nao le de novo).
    setCapturedCompetitors("flow-new", [{ id: "MLB-NEW", price: 30 }]);

    const cache = (globalThis as typeof globalThis & {
      mlSimulationCompetitorCache?: Map<string, unknown>;
    }).mlSimulationCompetitorCache;
    expect(cache?.has("flow-old")).toBe(false);
    expect(getCapturedCompetitors("flow-new")).toEqual([{ id: "MLB-NEW", price: 30 }]);
  });

  it("reutiliza o mesmo Map entre bundles carregados (padrao singleton via globalThis)", async () => {
    const first = await import("@/lib/ml-simulation-competitor-cache");
    first.setCapturedCompetitors("flow-4", [{ id: "MLB4", price: 1 }]);

    vi.resetModules();
    const second = await import("@/lib/ml-simulation-competitor-cache");

    expect(second.getCapturedCompetitors("flow-4")).toEqual([{ id: "MLB4", price: 1 }]);
  });
});
