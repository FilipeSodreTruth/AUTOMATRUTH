import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { SESSION_COOKIE } from "@/lib/auth-token";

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
    const response = await GET(new Request("https://app.test/api/admin/runtime-diagnostics"));
    expect(response.status).toBe(role ? 403 : 401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const payload = await response.json();
    expect(payload.ok).toBe(false);
    expect(typeof payload.error).toBe("string");
    expect(payload.snapshot).toBeUndefined();
    expect(getRuntimeDiagnostics).not.toHaveBeenCalled();
  });

  it("devolve a fotografia para admin sem cache", async () => {
    const response = await GET(new Request("https://app.test/api/admin/runtime-diagnostics"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: true, snapshot });
  });

  it("retorna erro generico sem revelar falha interna do coletor", async () => {
    vi.mocked(getRuntimeDiagnostics).mockRejectedValue(new Error("SECRET internal filesystem path /private"));
    const response = await GET(new Request("https://app.test/api/admin/runtime-diagnostics"));
    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const payload = await response.json();
    expect(payload).toEqual({ ok: false, error: "Nao foi possivel coletar o diagnostico de recursos." });
    expect(JSON.stringify(payload)).not.toContain("SECRET");
  });
});

describe("middleware de runtime-diagnostics", () => {
  it.each([undefined, "cookie-invalido"])("nega cookie %j sem armazenar a resposta", async (cookie) => {
    const request = new NextRequest("http://localhost/api/admin/runtime-diagnostics", {
      headers: cookie ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {},
    });
    const response = await middleware(request);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "Nao autenticado." });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(getRuntimeDiagnostics).not.toHaveBeenCalled();
  });

  it.each(["/api/projects", "/api/admin/runtime-diagnostics/extra"])("preserva a recusa de outra API %s", async (path) => {
    const response = await middleware(new NextRequest(`http://localhost${path}`));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "Nao autenticado." });
    expect(response.headers.get("Cache-Control")).toBeNull();
  });
});

it("mostra só limites do banco e estado da montagem quando o administrador solicita", async () => {
  vi.stubEnv("DATABASE_URL","postgresql://user:private@localhost:5432/private?connection_limit=5&pool_timeout=30");
  try {
    const response = await GET(new Request("https://app.test/api/admin/runtime-diagnostics?infra=1"));
    const result = await response.json();
    expect(result.infrastructure).toMatchObject({ connectionLimit:5, poolTimeout:30 });
    expect([true,false,null]).toContain(result.infrastructure.imageCacheMount);
    expect(JSON.stringify(result)).not.toContain("private");
  } finally {vi.unstubAllEnvs();}
});
