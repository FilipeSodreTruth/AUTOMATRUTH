import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(), ensureProjectAccess: vi.fn(),
  projectFindUnique: vi.fn(), projectUpdate: vi.fn(), logAudit: vi.fn()
}));
vi.mock("@/lib/session", () => ({
  getSessionUser: mocks.getSessionUser,
  isAdmin: (user: { role: string } | null) => user?.role === "admin"
}));
vi.mock("@/lib/project-context", () => ({
  ensureProjectAccess: mocks.ensureProjectAccess, canManageCollaborators: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { project: { findUnique: mocks.projectFindUnique, update: mocks.projectUpdate } }
}));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.logAudit }));

import { PATCH } from "@/app/api/projects/[id]/route";
import { missingRequiredImages } from "@/lib/erp-export-shared";

const project = { id: "p1", name: "Projeto", ownerId: "owner", baseOnly: false, requiresFullImageSet: true };
const admin = { id: "admin", name: "Admin", email: "admin@example.test", role: "admin" };

function patch(body: unknown) {
  return PATCH(new Request("http://localhost/api/projects/p1", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  }), { params: Promise.resolve({ id: "p1" }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSessionUser.mockResolvedValue(admin);
  mocks.ensureProjectAccess.mockResolvedValue(true);
  mocks.projectFindUnique.mockResolvedValue(project);
  mocks.projectUpdate.mockImplementation(async ({ data }) => ({ ...project, ...data }));
});

describe("PATCH projeto: exigência de fotos na exportação", () => {
  it.each(["Admin", "Sofré", "BEJOTA", "Master", "Danuza", "Vitor", "Kirsch", "BEJOTAII"])(
    "%s com perfil admin libera o projeto e o exportador aceita as fotos atuais", async (name) => {
      mocks.getSessionUser.mockResolvedValue({ ...admin, name });
      const response = await patch({ requiresFullImageSet: false });
      const data = await response.json();
      expect(response.status).toBe(200);
      expect(data.project.requiresFullImageSet).toBe(false);
      expect(missingRequiredImages({ ownImages: null, images: [] }, data.project)).toBeNull();
      expect(mocks.projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { requiresFullImageSet: false } });
    }
  );

  it("admin restaura a exigência de fotos completas", async () => {
    mocks.projectFindUnique.mockResolvedValue({ ...project, requiresFullImageSet: false });
    const response = await patch({ requiresFullImageSet: true });
    const data = await response.json();
    expect(data.project.requiresFullImageSet).toBe(true);
    expect(missingRequiredImages({ ownImages: null, images: [] }, data.project)).toEqual([
      "1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"
    ]);
    expect(mocks.projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { requiresFullImageSet: true } });
  });

  it.each([
    { id: "owner", role: "operador", name: "Pedro" },
    { id: "collaborator", role: "operador", name: "Sofré" },
    { id: "owner", role: "cliente", name: "Cliente" }
  ])("recusa alteração direta por não administrador, mesmo com acesso: %o", async (user) => {
    mocks.getSessionUser.mockResolvedValue(user);
    const response = await patch({ name: "Outro nome", requiresFullImageSet: false });
    expect(response.status).toBe(403);
    expect((await response.json()).ok).toBe(false);
    expect(mocks.projectUpdate).not.toHaveBeenCalled();
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });

  it.each(["false", 0, null, [], {}])("recusa valor inválido %j sem persistir", async (value) => {
    const response = await patch({ requiresFullImageSet: value });
    expect(response.status).toBe(400);
    expect((await response.json()).ok).toBe(false);
    expect(mocks.projectUpdate).not.toHaveBeenCalled();
  });

  it("sem sessão recebe 401", async () => {
    mocks.getSessionUser.mockResolvedValue(null);
    expect((await patch({ requiresFullImageSet: false })).status).toBe(401);
    expect(mocks.projectUpdate).not.toHaveBeenCalled();
  });

  it("mantém a checagem de acesso ao projeto", async () => {
    mocks.ensureProjectAccess.mockResolvedValue(false);
    expect((await patch({ requiresFullImageSet: false })).status).toBe(404);
    expect(mocks.projectUpdate).not.toHaveBeenCalled();
  });

  it("alteração de outro campo não muda a exigência", async () => {
    mocks.getSessionUser.mockResolvedValue({ id: "owner", role: "operador" });
    const response = await patch({ name: "Novo nome" });
    expect(response.status).toBe(200);
    expect((await response.json()).project.requiresFullImageSet).toBe(true);
    expect(mocks.projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { name: "Novo nome" } });
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });

  it("registra quem mudou e os valores anterior e novo na auditoria", async () => {
    await patch({ requiresFullImageSet: false });
    expect(mocks.logAudit).toHaveBeenCalledWith(admin, {
      action: "project.photo-export-requirement", targetType: "project", targetId: "p1", targetName: "Projeto",
      detail: { requiresFullImageSetBefore: true, requiresFullImageSetAfter: false }
    });
  });
});
