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

const { projectFindUnique, collaboratorFindMany, userFindMany, userFindUnique, collaboratorUpsert } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  collaboratorFindMany: vi.fn(),
  userFindMany: vi.fn(),
  userFindUnique: vi.fn(),
  collaboratorUpsert: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    projectCollaborator: { findMany: collaboratorFindMany, upsert: collaboratorUpsert },
    user: { findMany: userFindMany, findUnique: userFindUnique }
  }
}));

import { GET, POST } from "@/app/api/projects/[id]/collaborators/route";
import { getSessionUser } from "@/lib/session";

const owner = { id: "owner-1", email: "owner@x.com", role: "operador" };
const project = { id: "project-1", ownerId: "owner-1", name: "Projeto X" };
const params = { params: Promise.resolve({ id: "project-1" }) };

function postRequest(body: unknown) {
  return new Request("http://localhost/api/projects/project-1/collaborators", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  projectFindUnique.mockReset();
  collaboratorFindMany.mockReset();
  userFindMany.mockReset();
  userFindUnique.mockReset();
  collaboratorUpsert.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(owner as never);
  projectFindUnique.mockResolvedValue(project);
});

describe("GET /api/projects/[id]/collaborators", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await GET(new Request("http://localhost"), params);
    expect(response.status).toBe(401);
  });

  it("projeto nao encontrado -> 404", async () => {
    projectFindUnique.mockResolvedValue(null);
    const response = await GET(new Request("http://localhost"), params);
    expect(response.status).toBe(404);
  });

  it("nao e dono nem admin -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "other-1", email: "o@x.com", role: "operador" } as never);
    const response = await GET(new Request("http://localhost"), params);
    expect(response.status).toBe(403);
  });

  it("dono: retorna colaboradores atuais e usuarios elegiveis, excluindo dono/ja-colaborador", async () => {
    collaboratorFindMany.mockResolvedValue([
      { userId: "collab-1", addedAt: new Date("2026-08-14T10:00:00.000Z"), user: { id: "collab-1", name: "Colega", email: "colega@x.com" } }
    ]);
    userFindMany.mockResolvedValue([{ id: "collab-2", name: null, email: "outro@x.com" }]);

    const response = await GET(new Request("http://localhost"), params);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.collaborators).toEqual([
      { userId: "collab-1", name: "Colega", email: "colega@x.com", addedAt: "2026-08-14T10:00:00.000Z" }
    ]);
    expect(payload.addable).toEqual([{ userId: "collab-2", name: null, email: "outro@x.com" }]);
    expect(userFindMany).toHaveBeenCalledWith({
      where: { role: "operador", id: { notIn: ["owner-1", "collab-1"] } },
      select: { id: true, name: true, email: true },
      orderBy: { email: "asc" }
    });
  });
});

describe("POST /api/projects/[id]/collaborators", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(postRequest({ userId: "collab-1" }), params);
    expect(response.status).toBe(401);
  });

  it("nao e dono nem admin -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "other-1", email: "o@x.com", role: "operador" } as never);
    const response = await POST(postRequest({ userId: "collab-1" }), params);
    expect(response.status).toBe(403);
  });

  it("sem userId -> 400", async () => {
    const response = await POST(postRequest({}), params);
    expect(response.status).toBe(400);
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it("tentar adicionar o proprio dono -> 400", async () => {
    const response = await POST(postRequest({ userId: "owner-1" }), params);
    expect(response.status).toBe(400);
  });

  it("usuario alvo nao existe -> 400", async () => {
    userFindUnique.mockResolvedValue(null);
    const response = await POST(postRequest({ userId: "collab-1" }), params);
    expect(response.status).toBe(400);
  });

  it("usuario alvo e cliente -> 400", async () => {
    userFindUnique.mockResolvedValue({ id: "cli-1", role: "cliente" });
    const response = await POST(postRequest({ userId: "cli-1" }), params);
    expect(response.status).toBe(400);
  });

  it("usuario alvo e admin -> 400", async () => {
    userFindUnique.mockResolvedValue({ id: "adm-1", role: "admin" });
    const response = await POST(postRequest({ userId: "adm-1" }), params);
    expect(response.status).toBe(400);
  });

  it("operador valido -> cria colaboracao (upsert idempotente)", async () => {
    userFindUnique.mockResolvedValue({ id: "collab-1", role: "operador" });
    const response = await POST(postRequest({ userId: "collab-1" }), params);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(collaboratorUpsert).toHaveBeenCalledWith({
      where: { projectId_userId: { projectId: "project-1", userId: "collab-1" } },
      create: { projectId: "project-1", userId: "collab-1", addedByUserId: "owner-1" },
      update: {}
    });
  });
});
