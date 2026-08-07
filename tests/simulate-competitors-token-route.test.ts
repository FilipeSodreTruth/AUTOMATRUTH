import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));
vi.mock("@/lib/auth-token", () => ({ signToken: vi.fn() }));

import { GET } from "@/app/api/ml/simulate-competitors-token/route";
import { signToken } from "@/lib/auth-token";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  vi.mocked(signToken).mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
  vi.mocked(signToken).mockResolvedValue("signed-token-value");
});

describe("GET /api/ml/simulate-competitors-token", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(401);
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await GET();

    expect(response.status).toBe(403);
  });

  it("emite um token com o escopo extension_pricing_simulation", async () => {
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.token).toBe("signed-token-value");
    expect(signToken).toHaveBeenCalledWith({
      scope: "extension_pricing_simulation",
      exp: expect.any(Number)
    });
  });
});
