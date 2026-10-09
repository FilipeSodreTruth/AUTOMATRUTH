import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: { role: string } | null) => user?.role === "admin" }));
vi.mock("@/lib/runtime-diagnostics", () => ({ getRuntimeDiagnostics: vi.fn() }));

import { GET } from "@/app/api/admin/runtime-diagnostics/route";
import { getSessionUser } from "@/lib/session";
import { getRuntimeDiagnostics, type RuntimeDiagnostics } from "@/lib/runtime-diagnostics";

const snapshot: RuntimeDiagnostics = {
  observedAtMs: 10000, uptimeMs: 5000, processStartedAtMs: 5000,
  cpuUserUs: 1000, cpuSystemUs: 100, eventLoopActiveMs: 10, eventLoopIdleMs: 20,
  rssBytes: 8192, heapUsedBytes: 2048, heapTotalBytes: 4096,
  cgroup: { usageUs: null, userUs: null, systemUs: null, periods: null, throttledPeriods: null, throttledUs: null, quotaUs: null, periodUs: null, memoryCurrentBytes: null, memoryMaxBytes: null },
};

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(getRuntimeDiagnostics).mockReset();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "admin-1", email: "admin@example.com", name: null, role: "admin", theme: null, clientAccountId: null });
  vi.mocked(getRuntimeDiagnostics).mockResolvedValue(snapshot);
});

describe("GET /api/admin/runtime-diagnostics", () => {
  it.each([null, "operador", "cliente"])("nega sessao %j antes de coletar recursos", async (role) => {
    vi.mocked(getSessionUser).mockResolvedValue(role ? { id: "user-1", email: "user@example.com", name: null, role, theme: null, clientAccountId: null } : null);
    const response = await GET();
    expect(response.status).toBe(role ? 403 : 401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const payload = await response.json();
    expect(payload.ok).toBe(false);
    expect(typeof payload.error).toBe("string");
    expect(payload.snapshot).toBeUndefined();
    expect(getRuntimeDiagnostics).not.toHaveBeenCalled();
  });

  it("devolve a fotografia para admin sem cache", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: true, snapshot });
  });

  it("retorna erro generico sem revelar falha interna do coletor", async () => {
    vi.mocked(getRuntimeDiagnostics).mockRejectedValue(new Error("SECRET internal filesystem path /private"));
    const response = await GET();
    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const payload = await response.json();
    expect(payload).toEqual({ ok: false, error: "Nao foi possivel coletar o diagnostico de recursos." });
    expect(JSON.stringify(payload)).not.toContain("SECRET");
  });
});
