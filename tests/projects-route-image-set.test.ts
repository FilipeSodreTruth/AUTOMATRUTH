import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isAdmin: () => false }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
const { projectFindUnique, projectUpdate } = vi.hoisted(() => ({ projectFindUnique: vi.fn(), projectUpdate: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findUnique: projectFindUnique, update: projectUpdate, create: vi.fn(), findMany: vi.fn() } } }));

import { PATCH } from "@/app/api/projects/[id]/route";

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "p1" }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "p1", ownerId: "u1", name: "Projeto" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectUpdate.mockResolvedValue({ id: "p1", imageSet: "roupa" });
});

describe("PATCH /api/projects/[id] - imageSet", () => {
  it("grava o conjunto quando o valor e valido", async () => {
    const res = await patch({ imageSet: "roupa" });
    expect(res.status).toBe(200);
    expect(projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { imageSet: "roupa" } });
  });

  it("recusa valor invalido com 400 e nao grava nada", async () => {
    const res = await patch({ imageSet: "moveis" });
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.ok).toBe(false);
    expect(projectUpdate).not.toHaveBeenCalled();
  });

  it("nao mexe no conjunto quando o campo nao vem no corpo", async () => {
    await patch({ name: "Outro nome" });
    expect(projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { name: "Outro nome" } });
  });
});
