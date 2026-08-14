import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  // canManageCollaborators (lib/project-context.ts, ja mesclado na Task 2)
  // tambem importa isAdmin/isCliente de "@/lib/session" - sem isso aqui, o
  // mock do modulo inteiro deixa isAdmin/isCliente undefined e qualquer
  // chamada real a canManageCollaborators quebra. Mantem o mesmo
  // comportamento do real.
  isAdmin: (user: { role?: string } | null) => user?.role === "admin",
  isCliente: (user: { role?: string } | null) => user?.role === "cliente"
}));

const { projectFindUnique, collaboratorDeleteMany } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  collaboratorDeleteMany: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { project: { findUnique: projectFindUnique }, projectCollaborator: { deleteMany: collaboratorDeleteMany } }
}));

import { DELETE } from "@/app/api/projects/[id]/collaborators/[userId]/route";
import { getSessionUser } from "@/lib/session";

const owner = { id: "owner-1", email: "owner@x.com", role: "operador" };
const project = { id: "project-1", ownerId: "owner-1", name: "Projeto X" };
const params = { params: Promise.resolve({ id: "project-1", userId: "collab-1" }) };

function request() {
  return new Request("http://localhost/api/projects/project-1/collaborators/collab-1", { method: "DELETE" });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  projectFindUnique.mockReset();
  collaboratorDeleteMany.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(owner as never);
  projectFindUnique.mockResolvedValue(project);
  collaboratorDeleteMany.mockResolvedValue({ count: 1 });
});

describe("DELETE /api/projects/[id]/collaborators/[userId]", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await DELETE(request(), params);
    expect(response.status).toBe(401);
  });

  it("nao e dono nem admin -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "other-1", email: "o@x.com", role: "operador" } as never);
    const response = await DELETE(request(), params);
    expect(response.status).toBe(403);
  });

  it("dono remove colaborador -> ok, deleteMany por projeto+usuario", async () => {
    const response = await DELETE(request(), params);
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(collaboratorDeleteMany).toHaveBeenCalledWith({ where: { projectId: "project-1", userId: "collab-1" } });
  });

  it("remover quem nao e colaborador nao da erro (idempotente)", async () => {
    collaboratorDeleteMany.mockResolvedValue({ count: 0 });
    const response = await DELETE(request(), params);
    expect(response.status).toBe(200);
  });
});
