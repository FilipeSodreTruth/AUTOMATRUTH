import { it, expect, vi, beforeEach } from "vitest";

const { userFindUnique, collaboratorFindUnique } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  collaboratorFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: userFindUnique }, projectCollaborator: { findUnique: collaboratorFindUnique } }
}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
import { canManageCollaborators, ensureProjectAccess } from "@/lib/project-context";
import type { SessionUser } from "@/lib/session";

beforeEach(() => { vi.resetAllMocks(); });

const user = (over: Partial<SessionUser> = {}): SessionUser => ({
  id: "u1", email: "u@x.com", name: null, role: "operador", theme: null, clientAccountId: null, ...over,
});

it("admin acessa qualquer projeto sem consultar o banco", async () => {
  const ok = await ensureProjectAccess(user({ role: "admin" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(true);
  expect(userFindUnique).not.toHaveBeenCalled();
  expect(collaboratorFindUnique).not.toHaveBeenCalled();
});

it("dono acessa o proprio projeto sem consultar o banco", async () => {
  const ok = await ensureProjectAccess(user(), { id: "p1", ownerId: "u1" });
  expect(ok).toBe(true);
  expect(userFindUnique).not.toHaveBeenCalled();
  expect(collaboratorFindUnique).not.toHaveBeenCalled();
});

it("operador sem ser dono/admin/colaborador nao acessa projeto alheio", async () => {
  collaboratorFindUnique.mockResolvedValue(null);
  const ok = await ensureProjectAccess(user(), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
  expect(collaboratorFindUnique).toHaveBeenCalledWith({
    where: { projectId_userId: { projectId: "p1", userId: "u1" } }
  });
});

it("colaborador acessa o projeto compartilhado com ele", async () => {
  collaboratorFindUnique.mockResolvedValue({ id: "c1", projectId: "p1", userId: "u1", addedByUserId: "u2", addedAt: new Date() });
  const ok = await ensureProjectAccess(user(), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(true);
});

it("cliente acessa projeto de OUTRO usuario da MESMA conta", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: "acc1" }); // conta do dono do projeto
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(true);
  expect(userFindUnique).toHaveBeenCalledWith({ where: { id: "u2" }, select: { clientAccountId: true } });
  expect(collaboratorFindUnique).not.toHaveBeenCalled();
});

it("cliente NAO acessa projeto de usuario de outra conta", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: "acc2" });
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
});

it("cliente cujo dono do projeto nao tem conta (dono interno) nao acessa", async () => {
  userFindUnique.mockResolvedValue({ clientAccountId: null });
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
});

it("cliente sem clientAccountId nao ganha acesso extra nem consulta o banco", async () => {
  const ok = await ensureProjectAccess(user({ role: "cliente" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
  expect(userFindUnique).not.toHaveBeenCalled();
});

it("dono do projeto nao existe mais no banco -> cliente sem acesso", async () => {
  userFindUnique.mockResolvedValue(null);
  const ok = await ensureProjectAccess(user({ role: "cliente", clientAccountId: "acc1" }), { id: "p1", ownerId: "u2" });
  expect(ok).toBe(false);
});

it("canManageCollaborators: admin pode gerenciar qualquer projeto", () => {
  expect(canManageCollaborators(user({ role: "admin" }), { ownerId: "u2" })).toBe(true);
});

it("canManageCollaborators: dono pode gerenciar o proprio projeto", () => {
  expect(canManageCollaborators(user(), { ownerId: "u1" })).toBe(true);
});

it("canManageCollaborators: colaborador comum NAO pode gerenciar (so dono/admin)", () => {
  expect(canManageCollaborators(user(), { ownerId: "u2" })).toBe(false);
});

it("canManageCollaborators: cliente dono do proprio projeto NAO pode gerenciar colaboradores", () => {
  expect(canManageCollaborators(user({ role: "cliente", id: "u1" }), { ownerId: "u1" })).toBe(false);
});
