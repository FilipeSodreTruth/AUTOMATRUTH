import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));

const { getCapturedCompetitors } = vi.hoisted(() => ({
  getCapturedCompetitors: vi.fn()
}));
vi.mock("@/lib/ml-simulation-competitor-cache", () => ({ getCapturedCompetitors }));

import { GET } from "@/app/api/pricing/simulate-competitors/[flowId]/route";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const context = { params: Promise.resolve({ flowId: "flow-1" }) };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  getCapturedCompetitors.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
});

describe("GET /api/pricing/simulate-competitors/[flowId]", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await GET(new Request("http://localhost"), context);

    expect(response.status).toBe(401);
    expect(getCapturedCompetitors).not.toHaveBeenCalled();
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await GET(new Request("http://localhost"), context);

    expect(response.status).toBe(403);
  });

  it("retorna ready:false quando nada foi capturado ainda", async () => {
    getCapturedCompetitors.mockReturnValue(null);

    const response = await GET(new Request("http://localhost"), context);
    const body = await response.json();

    expect(getCapturedCompetitors).toHaveBeenCalledWith("flow-1");
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, ready: false });
  });

  it("retorna ready:true com os competitors quando ja chegou", async () => {
    const competitors = [{ id: "MLB1", price: 42 }];
    getCapturedCompetitors.mockReturnValue(competitors);

    const response = await GET(new Request("http://localhost"), context);
    const body = await response.json();

    expect(body).toEqual({ ok: true, ready: true, competitors });
  });
});
