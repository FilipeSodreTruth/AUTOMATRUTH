import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { projectFindUnique } = vi.hoisted(() => ({ projectFindUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { project: { findUnique: projectFindUnique } }
}));

const { findMinimumTikTokPrice } = vi.hoisted(() => ({
  findMinimumTikTokPrice: vi.fn()
}));
vi.mock("@/lib/tiktok-pricing", async () => {
  const actual = await vi.importActual<typeof import("@/lib/tiktok-pricing")>(
    "@/lib/tiktok-pricing"
  );
  return { ...actual, findMinimumTikTokPrice };
});

import { POST } from "@/app/api/projects/[id]/simulate-tiktok-price/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };

const validBody = {
  cost: "50,00",
  marginPercent: "20",
  taxPercent: "0",
  extraPercent: "0",
  extraFixedFee: "0"
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/projects/project-1/simulate-tiktok-price", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "project-1" }) };

const scenario = {
  priceCents: 12_000,
  costCents: 5_000,
  fees: { percentBps: 1000, percentFeeCents: 1200, fixedFeeCents: 400, totalFeeCents: 1600 },
  shippingServiceFeeCents: 0,
  taxCents: 0,
  extraPercentCents: 0,
  extraFixedCents: 0,
  totalDeductionsCents: 1600,
  netReceivableCents: 10_400,
  profitCents: 5_400,
  marginBps: 4500,
  policyVersion: "tiktok-br-2026-07"
};

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  projectFindUnique.mockReset();
  findMinimumTikTokPrice.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  findMinimumTikTokPrice.mockReturnValue(scenario as never);
});

describe("POST /api/projects/[id]/simulate-tiktok-price", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(401);
    expect(findMinimumTikTokPrice).not.toHaveBeenCalled();
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(403);
  });

  it("retorna 404 quando o projeto não é acessível", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(404);
  });

  it.each([
    ["cost", "0"],
    ["marginPercent", "-1"],
    ["marginPercent", ""],
    ["taxPercent", "abc"]
  ])("retorna 400 quando %s é inválido", async (field, invalidValue) => {
    const response = await POST(
      request({ ...validBody, [field]: invalidValue }),
      context
    );

    expect(response.status).toBe(400);
    expect(findMinimumTikTokPrice).not.toHaveBeenCalled();
  });

  it("aceita marginPercent igual a 0 (cenário de break-even)", async () => {
    const response = await POST(
      request({ ...validBody, marginPercent: "0" }),
      context
    );

    expect(response.status).toBe(200);
    expect(findMinimumTikTokPrice).toHaveBeenCalledWith(
      expect.objectContaining({ desiredMarginBps: 0 })
    );
  });

  it("trata taxPercent/extraPercent/extraFixedFee ausentes ou em branco como 0", async () => {
    const { taxPercent: _taxPercent, ...rest } = validBody;
    const response = await POST(
      request({ ...rest, extraPercent: "", extraFixedFee: "" }),
      context
    );

    expect(response.status).toBe(200);
    expect(findMinimumTikTokPrice).toHaveBeenCalledWith(
      expect.objectContaining({ taxBps: 0, extraPercentBps: 0, extraFixedCents: 0 })
    );
  });

  it("retorna 400 quando a margem é inalcançável (RangeError)", async () => {
    findMinimumTikTokPrice.mockImplementation(() => {
      throw new RangeError("Margem de 999999 bps inalcançável até 100000000 centavos");
    });

    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toContain("inalcançável");
  });

  it("converte os campos pra centavos/bps, chama o motor e retorna o cenário", async () => {
    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(findMinimumTikTokPrice).toHaveBeenCalledWith({
      costCents: 5000,
      desiredMarginBps: 2000,
      taxBps: 0,
      extraPercentBps: 0,
      extraFixedCents: 0
    });
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, scenario });
  });
});
