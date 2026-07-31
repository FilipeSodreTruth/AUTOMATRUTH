import { it, expect, vi, beforeEach } from "vitest";

// vi.hoisted() garante que a fn existe ANTES do vi.mock() hoistado pelo vitest.
const { userFindUnique } = vi.hoisted(() => ({ userFindUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: userFindUnique } } }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
import { ensureProjectAccess } from "@/lib/project-context";
import type { SessionUser } from "@/lib/session";

beforeEach(() => { vi.clearAllMocks(); });

const user = (over: Partial<SessionUser> = {}): SessionUser => ({
  id: "u1", email: "u@x.com", name: null, role: "operador", theme: null, clientAccountId: null, ...over,
});

it("admin acessa qualquer projeto sem consultar o banco", async () => {
  const ok = await ensureProjectAccess(user({ role: "admin" }), { ownerId: "u2" });
  expect(ok).toBe(true);
  expect(userFindUnique).not.toHaveBeenCalled();
});

it("dono acessa o proprio projeto sem consultar o banco", async () => {
  const ok = await ensureProjectAccess(user(), { ownerId: "u1" });
  expect(ok).toBe(true);
  expect(userFindUnique).not.toHaveBeenCalled();
});

it("operador nao acessa projeto alheio", async () => {
  const ok = await ensureProjectAccess(user(), { ownerId: "u2" });
  expect(ok).toBe(false);
  expect(userFindUnique).not.toHaveBeenCalled();
});

it("cliente acessa projeto de OUTRO usuario da MESMA conta", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: "acc1" }); // conta do dono do projeto
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { ownerId: "u2" });
  expect(ok).toBe(true);
  expect(userFindUnique).toHaveBeenCalledWith({ where: { id: "u2" }, select: { clientAccountId: true } });
});

it("cliente NAO acessa projeto de usuario de outra conta", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: "acc2" });
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { ownerId: "u2" });
  expect(ok).toBe(false);
});

it("cliente cujo dono do projeto nao tem conta (dono interno) nao acessa", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: null });
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { ownerId: "u2" });
  expect(ok).toBe(false);
});

it("cliente sem clientAccountId nao ganha acesso extra nem consulta o banco", async () => {
  const ok = await ensureProjectAccess(user({ role: "cliente" }), { ownerId: "u2" });
  expect(ok).toBe(false);
  expect(userFindUnique).not.toHaveBeenCalled();
});

it("dono do projeto nao existe mais no banco -> sem acesso", async () => {
  userFindUnique.mockResolvedValue(null);
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { ownerId: "u2" });
  expect(ok).toBe(false);
});
