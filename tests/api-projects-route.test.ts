import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));

const { projectFindMany } = vi.hoisted(() => ({ projectFindMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findMany: projectFindMany } } }));

import { GET } from "@/app/api/projects/route";
import { getSessionUser } from "@/lib/session";

const operator = { id: "user-1", email: "user@example.com", role: "operador" };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  projectFindMany.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(operator as never);
  projectFindMany.mockResolvedValue([]);
});

describe("GET /api/projects", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(401);
  });

  it("operador: filtra por dono OU colaborador, nunca todos", async () => {
    await GET();
    expect(projectFindMany).toHaveBeenCalledWith({
      where: {
        OR: [{ ownerId: "user-1" }, { collaborators: { some: { userId: "user-1" } } }],
        deletedAt: null
      },
      orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
      include: { owner: { select: { email: true, name: true } }, _count: { select: { products: true } } }
    });
  });

  it("admin: sem filtro de dono/colaborador, ve todos", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...operator, role: "admin" } as never);
    await GET();
    expect(projectFindMany).toHaveBeenCalledWith({
      where: { deletedAt: null },
      orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
      include: { owner: { select: { email: true, name: true } }, _count: { select: { products: true } } }
    });
  });
});
