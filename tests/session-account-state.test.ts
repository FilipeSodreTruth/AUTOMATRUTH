import { describe, it, expect, vi, beforeEach } from "vitest";

// Sessao viva de conta cliente tem que MORRER quando a conta bloqueia - senao o
// cookie de 30 dias sobrevive ao fim do plano. Operador/admin (clientAccountId
// null) nao paga nenhuma query extra por isso.
const { cookiesGet, verifyToken, userFindUnique, getAccountUsage } = vi.hoisted(() => ({
  cookiesGet: vi.fn(),
  verifyToken: vi.fn(),
  userFindUnique: vi.fn(),
  getAccountUsage: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookiesGet }) }));
vi.mock("@/lib/auth-token", () => ({ SESSION_COOKIE: "sess", verifyToken }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: userFindUnique } } }));
vi.mock("@/lib/client-account-db", () => ({ getAccountUsage }));

import { getSessionUser } from "@/lib/session";

const cliente = { id: "u1", email: "c@x.com", name: null, role: "cliente", theme: null, clientAccountId: "acc1" };
const operador = { id: "u2", email: "op@x.com", name: null, role: "operador", theme: null, clientAccountId: null };

beforeEach(() => {
  vi.clearAllMocks();
  cookiesGet.mockReturnValue({ value: "token" });
  verifyToken.mockResolvedValue({ scope: "session", sub: "u1" });
});

describe("getSessionUser + estado da conta cliente", () => {
  it("conta bloqueada: sessao nao vale mais nada (null)", async () => {
    userFindUnique.mockResolvedValue(cliente);
    getAccountUsage.mockResolvedValue({ state: "bloqueada" });
    expect(await getSessionUser()).toBeNull();
  });

  it("conta ativa: devolve o usuario", async () => {
    userFindUnique.mockResolvedValue(cliente);
    getAccountUsage.mockResolvedValue({ state: "ativa" });
    expect(await getSessionUser()).toMatchObject({ id: "u1", role: "cliente" });
  });

  it("conta em carencia: continua logado (le e exporta)", async () => {
    userFindUnique.mockResolvedValue(cliente);
    getAccountUsage.mockResolvedValue({ state: "grace" });
    expect(await getSessionUser()).toMatchObject({ id: "u1" });
  });

  it("operador/admin: nenhuma query de conta cliente", async () => {
    userFindUnique.mockResolvedValue(operador);
    expect(await getSessionUser()).toMatchObject({ id: "u2" });
    expect(getAccountUsage).not.toHaveBeenCalled();
  });

  it("token invalido: null sem tocar no banco", async () => {
    verifyToken.mockResolvedValue(null);
    expect(await getSessionUser()).toBeNull();
    expect(userFindUnique).not.toHaveBeenCalled();
    expect(getAccountUsage).not.toHaveBeenCalled();
  });
});
