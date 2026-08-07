import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { projectFindUnique, configFindUnique } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  configFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectMarketplaceConfig: { findUnique: configFindUnique }
  }
}));

const { findMinimumShopeePrice } = vi.hoisted(() => ({
  findMinimumShopeePrice: vi.fn()
}));
vi.mock("@/lib/shopee-pricing", async () => {
  const actual = await vi.importActual<typeof import("@/lib/shopee-pricing")>(
    "@/lib/shopee-pricing"
  );
  return { ...actual, findMinimumShopeePrice };
});

import { POST } from "@/app/api/projects/[id]/simulate-shopee-price/route";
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
  return new Request("http://localhost/api/projects/project-1/simulate-shopee-price", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "project-1" }) };

const scenario = {
  priceCents: 12_000,
  costCents: 5_000,
  fees: { percentBps: 1400, percentFeeCents: 1680, fixedFeeCents: 0, cpfExtraCents: 0, totalFeeCents: 1680, pixSubsidyBps: 0 },
  taxCents: 0,
  extraPercentCents: 0,
  extraFixedCents: 0,
  sellerShippingCostCents: 0,
  totalDeductionsCents: 1680,
  netReceivableCents: 10_320,
  profitCents: 5_320,
  marginBps: 4433,
  policyVersion: "shopee-br-2026-03"
};

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  projectFindUnique.mockReset();
  configFindUnique.mockReset();
  findMinimumShopeePrice.mockReset();

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  configFindUnique.mockResolvedValue({ sellerType: "cpf_under_450" });
  findMinimumShopeePrice.mockReturnValue(scenario as never);
});

describe("POST /api/projects/[id]/simulate-shopee-price", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(401);
    expect(findMinimumShopeePrice).not.toHaveBeenCalled();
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
    ["taxPercent", "abc"],
    ["extraPercent", "xyz"],
    ["extraFixedFee", "invalid"]
  ])("retorna 400 quando %s é inválido", async (field, invalidValue) => {
    const response = await POST(
      request({ ...validBody, [field]: invalidValue }),
      context
    );

    expect(response.status).toBe(400);
    expect(findMinimumShopeePrice).not.toHaveBeenCalled();
  });

  it("aceita marginPercent igual a 0 (cenário de break-even)", async () => {
    const response = await POST(
      request({ ...validBody, marginPercent: "0" }),
      context
    );

    expect(response.status).toBe(200);
    expect(findMinimumShopeePrice).toHaveBeenCalledWith(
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
    expect(findMinimumShopeePrice).toHaveBeenCalledWith(
      expect.objectContaining({ taxBps: 0, extraPercentBps: 0, extraFixedCents: 0 })
    );
  });

  it("retorna 400 quando a margem é inalcançável (RangeError)", async () => {
    findMinimumShopeePrice.mockImplementation(() => {
      throw new RangeError("Margem inalcançável");
    });

    const response = await POST(request(validBody), context);

    expect(response.status).toBe(400);
  });

  it("usa o sellerType explícito do corpo quando informado, sem consultar a config do projeto", async () => {
    await POST(request({ ...validBody, sellerType: "cnpj" }), context);

    expect(findMinimumShopeePrice).toHaveBeenCalledWith(
      expect.objectContaining({ sellerType: "cnpj" })
    );
  });

  it("usa o sellerType da config do projeto quando ausente no corpo", async () => {
    await POST(request(validBody), context);

    expect(configFindUnique).toHaveBeenCalledWith({
      where: { projectId_marketplace: { projectId: "project-1", marketplace: "shopee" } }
    });
    expect(findMinimumShopeePrice).toHaveBeenCalledWith(
      expect.objectContaining({ sellerType: "cpf_under_450" })
    );
  });

  it("usa 'cnpj' como default quando a config do projeto não existe", async () => {
    configFindUnique.mockResolvedValue(null);

    await POST(request(validBody), context);

    expect(findMinimumShopeePrice).toHaveBeenCalledWith(
      expect.objectContaining({ sellerType: "cnpj" })
    );
  });

  it("converte os campos pra centavos/bps e retorna o cenário", async () => {
    const response = await POST(request(validBody), context);
    const body = await response.json();

    expect(findMinimumShopeePrice).toHaveBeenCalledWith({
      costCents: 5000,
      sellerType: "cpf_under_450",
      desiredMarginBps: 2000,
      taxBps: 0,
      extraPercentBps: 0,
      extraFixedCents: 0
    });
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, scenario });
  });
});
