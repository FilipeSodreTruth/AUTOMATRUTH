import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";

type Counter = number | null;

export type RuntimeDiagnostics = {
  observedAtMs: Counter;
  uptimeMs: Counter;
  processStartedAtMs: Counter;
  cpuUserUs: Counter;
  cpuSystemUs: Counter;
  eventLoopActiveMs: Counter;
  eventLoopIdleMs: Counter;
  rssBytes: Counter;
  heapUsedBytes: Counter;
  heapTotalBytes: Counter;
  cgroup: {
    usageUs: Counter;
    userUs: Counter;
    systemUs: Counter;
    periods: Counter;
    throttledPeriods: Counter;
    throttledUs: Counter;
    quotaUs: Counter;
    periodUs: Counter;
    memoryCurrentBytes: Counter;
    memoryMaxBytes: Counter;
  };
};

function finiteNonnegative(value: number): Counter {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

// Identidade estavel entre fotografias deste processo, sem expor PID.
const processStartedAtMs = finiteNonnegative(Date.now() - process.uptime() * 1000);

function parseCounter(raw: string | null): Counter {
  const value = raw?.trim() ?? "";
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export async function getRuntimeDiagnostics(): Promise<RuntimeDiagnostics> {
  const [cpuStat, cpuMax, memoryCurrent, memoryMax] = await Promise.all([
    "/sys/fs/cgroup/cpu.stat",
    "/sys/fs/cgroup/cpu.max",
    "/sys/fs/cgroup/memory.current",
    "/sys/fs/cgroup/memory.max",
  ].map((path) => readFile(path, "utf8").catch(() => null)));

  const stat = new Map<string, Counter>();
  const allowed = new Set(["usage_usec", "user_usec", "system_usec", "nr_periods", "nr_throttled", "throttled_usec"]);
  for (const line of cpuStat?.split("\n") ?? []) {
    const [key, value, extra] = line.trim().split(/\s+/);
    if (allowed.has(key)) stat.set(key, extra === undefined ? parseCounter(value ?? null) : null);
  }
  const max = cpuMax?.trim().split(/\s+/) ?? [];

  // Amostragem do processo depois das leituras assincronas do cgroup.
  const observedAtMs = finiteNonnegative(Date.now());
  const uptimeMs = finiteNonnegative(process.uptime() * 1000);
  const cpu = process.cpuUsage();
  const memory = process.memoryUsage();
  const eventLoop = performance.eventLoopUtilization();

  return {
    observedAtMs,
    uptimeMs,
    processStartedAtMs,
    cpuUserUs: finiteNonnegative(cpu.user),
    cpuSystemUs: finiteNonnegative(cpu.system),
    eventLoopActiveMs: finiteNonnegative(eventLoop.active),
    eventLoopIdleMs: finiteNonnegative(eventLoop.idle),
    rssBytes: finiteNonnegative(memory.rss),
    heapUsedBytes: finiteNonnegative(memory.heapUsed),
    heapTotalBytes: finiteNonnegative(memory.heapTotal),
    cgroup: {
      usageUs: stat.get("usage_usec") ?? null,
      userUs: stat.get("user_usec") ?? null,
      systemUs: stat.get("system_usec") ?? null,
      periods: stat.get("nr_periods") ?? null,
      throttledPeriods: stat.get("nr_throttled") ?? null,
      throttledUs: stat.get("throttled_usec") ?? null,
      quotaUs: max.length === 2 ? parseCounter(max[0]) : null,
      periodUs: max.length === 2 ? parseCounter(max[1]) : null,
      memoryCurrentBytes: parseCounter(memoryCurrent),
      memoryMaxBytes: parseCounter(memoryMax),
    },
  };
}
