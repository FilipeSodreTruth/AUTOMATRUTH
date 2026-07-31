import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted() garante que as fns existem ANTES do vi.mock() hoistado pelo vitest.
const { accountFindUnique, consumptionCount, consumptionFindFirst, consumptionFindMany, productCount, projectFindUnique } = vi.hoisted(() => ({
  accountFindUnique: vi.fn(), consumptionCount: vi.fn(), consumptionFindFirst: vi.fn(),
  consumptionFindMany: vi.fn(), productCount: vi.fn(), projectFindUnique: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    clientAccount: { findUnique: accountFindUnique },
    creditConsumption: { count: consumptionCount, findFirst: consumptionFindFirst, findMany: consumptionFindMany },
    productReview: { count: productCount },
    project: { findUnique: projectFindUnique },
  },
}));
import { getAccountUsage, checkImportAllowance } from "@/lib/client-account-db";

beforeEach(() => { vi.clearAllMocks(); });

const DAY_MS = 24 * 60 * 60 * 1000;

const contaAtiva = () => {
  accountFindUnique.mockResolvedValue({
    id: "acc1", name: "Cliente X", suspendedAt: null,
    grants: [{ credits: 100, accessDays: 30, createdAt: new Date() }],
    users: [{ id: "u1" }],
  });
  consumptionCount.mockResolvedValue(10);
  consumptionFindFirst.mockResolvedValue({ createdAt: new Date() });
  consumptionFindMany.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ productReviewId: `p${i}` })));
  productCount.mockResolvedValue(25); // ativos NAO consumidos (a query ja usa notIn)
};

describe("getAccountUsage", () => {
  it("deriva status e calcula reservados/importAvailable", async () => {
    contaAtiva();
    const usage = await getAccountUsage("acc1");
    expect(usage).toMatchObject({ state: "ativa", balance: 90, reserved: 25, importAvailable: 65 });
  });

  it("conta inexistente: retorna null", async () => {
    accountFindUnique.mockResolvedValue(null);
    expect(await getAccountUsage("nao-existe")).toBeNull();
  });
});

describe("checkImportAllowance", () => {
  it("projeto sem conta cliente: libera", async () => {
    projectFindUnique.mockResolvedValue({ owner: { clientAccountId: null } });
    expect(await checkImportAllowance("proj1", 1000)).toEqual({ allowed: true });
  });

  it("conta em grace (grant vencido): bloqueia pedindo renovacao", async () => {
    contaAtiva();
    projectFindUnique.mockResolvedValue({ owner: { clientAccountId: "acc1" } });
    accountFindUnique.mockResolvedValue({
      id: "acc1", name: "Cliente X", suspendedAt: null,
      grants: [{ credits: 100, accessDays: 30, createdAt: new Date(Date.now() - 40 * DAY_MS) }],
      users: [{ id: "u1" }],
    });
    const res = await checkImportAllowance("proj1", 1);
    expect(res.allowed).toBe(false);
    expect(res.allowed === false && res.error).toContain("renovar");
  });

  it("rows acima do disponivel: bloqueia informando o que resta", async () => {
    contaAtiva();
    projectFindUnique.mockResolvedValue({ owner: { clientAccountId: "acc1" } });
    const res = await checkImportAllowance("proj1", 70);
    expect(res.allowed).toBe(false);
    expect(res.allowed === false && res.error).toContain("restam 65");
  });

  it("rows dentro do disponivel: libera", async () => {
    contaAtiva();
    projectFindUnique.mockResolvedValue({ owner: { clientAccountId: "acc1" } });
    expect(await checkImportAllowance("proj1", 50)).toEqual({ allowed: true });
  });
});
