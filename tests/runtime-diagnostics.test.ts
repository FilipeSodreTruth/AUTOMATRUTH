import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { getRuntimeDiagnostics } from "@/lib/runtime-diagnostics";

vi.mock("node:fs/promises", () => ({ readFile: vi.fn() }));

const emptyCgroup = {
  usageUs: null, userUs: null, systemUs: null, periods: null,
  throttledPeriods: null, throttledUs: null, quotaUs: null, periodUs: null,
  memoryCurrentBytes: null, memoryMaxBytes: null,
};

function files(contents: Record<string, string>) {
  vi.mocked(readFile).mockImplementation(async (path) => {
    const value = contents[String(path)];
    if (value === undefined) throw new Error("ENOENT");
    return value;
  });
}

beforeEach(() => {
  vi.mocked(readFile).mockReset();
  files({});
});

describe("getRuntimeDiagnostics", () => {
  it("retorna apenas os contadores conhecidos e os quatro arquivos permitidos", async () => {
    files({
      "/sys/fs/cgroup/cpu.stat": "usage_usec 12345\nuser_usec 10000\nsystem_usec 2345\nnr_periods 50\nnr_throttled 3\nthrottled_usec 987\nunknown_key 999\n",
      "/sys/fs/cgroup/cpu.max": "200000 100000\n",
      "/sys/fs/cgroup/memory.current": "4096\n",
      "/sys/fs/cgroup/memory.max": "8192\n",
    });
    const snapshot = await getRuntimeDiagnostics();
    expect(snapshot.cgroup).toEqual({
      usageUs: 12345, userUs: 10000, systemUs: 2345, periods: 50,
      throttledPeriods: 3, throttledUs: 987, quotaUs: 200000, periodUs: 100000,
      memoryCurrentBytes: 4096, memoryMaxBytes: 8192,
    });
    expect(vi.mocked(readFile).mock.calls).toEqual([
      ["/sys/fs/cgroup/cpu.stat", "utf8"], ["/sys/fs/cgroup/cpu.max", "utf8"],
      ["/sys/fs/cgroup/memory.current", "utf8"], ["/sys/fs/cgroup/memory.max", "utf8"],
    ]);
  });

  it("preserva as metricas reais do processo quando cgroup nao existe", async () => {
    const before = Date.now();
    const snapshot = await getRuntimeDiagnostics();
    expect(snapshot.cgroup).toEqual(emptyCgroup);
    expect(Object.keys(snapshot).sort()).toEqual([
      "observedAtMs", "uptimeMs", "processStartedAtMs", "cpuUserUs", "cpuSystemUs",
      "eventLoopActiveMs", "eventLoopIdleMs", "rssBytes", "heapUsedBytes", "heapTotalBytes", "cgroup",
    ].sort());
    for (const [key, value] of Object.entries(snapshot)) {
      if (key !== "cgroup") {
        expect(typeof value).toBe("number");
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
    }
    expect(snapshot.observedAtMs).toBeGreaterThanOrEqual(before);
    expect(snapshot.observedAtMs).toBeLessThanOrEqual(Date.now());
    expect(snapshot.processStartedAtMs).toBeLessThanOrEqual(snapshot.observedAtMs!);
    expect(snapshot.rssBytes).toBeGreaterThan(0);
    expect(snapshot.heapUsedBytes).toBeLessThanOrEqual(snapshot.heapTotalBytes!);
    expect((await getRuntimeDiagnostics()).processStartedAtMs).toBe(snapshot.processStartedAtMs);
  });

  it("interpreta limites max como ilimitados sem perder o periodo", async () => {
    files({ "/sys/fs/cgroup/cpu.max": "max 100000\n", "/sys/fs/cgroup/memory.max": "max\n" });
    expect((await getRuntimeDiagnostics()).cgroup).toEqual({ ...emptyCgroup, periodUs: 100000 });
  });

  it.each(["-1", "NaN", "Infinity", "1.5", "1e3", "0x10", "123abc", "9007199254740992", "", "1 2"])(
    "rejeita valor malformado ou inseguro: %j", async (invalid) => {
      files({
        "/sys/fs/cgroup/cpu.stat": `usage_usec ${invalid}\nuser_usec 0\n`,
        "/sys/fs/cgroup/cpu.max": `${invalid} 100000`,
        "/sys/fs/cgroup/memory.current": invalid,
        "/sys/fs/cgroup/memory.max": invalid,
      });
      const cgroup = (await getRuntimeDiagnostics()).cgroup;
      expect(cgroup.usageUs).toBeNull();
      expect(cgroup.userUs).toBe(0);
      expect(cgroup.quotaUs).toBeNull();
      expect(cgroup.memoryCurrentBytes).toBeNull();
      expect(cgroup.memoryMaxBytes).toBeNull();
    },
  );

  it("rejeita periodo invalido mantendo contadores independentes", async () => {
    files({ "/sys/fs/cgroup/cpu.max": "200000 -1", "/sys/fs/cgroup/cpu.stat": "usage_usec 0\nsystem_usec nope\nnr_periods Infinity" });
    expect((await getRuntimeDiagnostics()).cgroup).toEqual({ ...emptyCgroup, usageUs: 0, quotaUs: 200000 });
  });

  it("inicia as leituras em paralelo e coleta o processo depois que terminam", async () => {
    const releases: Array<() => void> = [];
    vi.mocked(readFile).mockImplementation(() => new Promise<string>((resolve) => {
      releases.push(() => resolve("0"));
    }));
    const cpu = vi.spyOn(process, "cpuUsage");
    try {
      const collecting = getRuntimeDiagnostics();
      expect(releases).toHaveLength(4);
      expect(cpu).not.toHaveBeenCalled();
      releases.forEach((release) => release());
      const snapshot = await collecting;
      expect(cpu).toHaveBeenCalledTimes(1);
      expect(snapshot.cgroup.memoryCurrentBytes).toBe(0);
    } finally {
      cpu.mockRestore();
    }
  });
});
