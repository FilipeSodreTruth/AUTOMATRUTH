import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isAdmin: () => false }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
const { projectCreate, projectFindUnique, projectUpdate } = vi.hoisted(() => ({ projectCreate: vi.fn(), projectFindUnique: vi.fn(), projectUpdate: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { create: projectCreate, findUnique: projectFindUnique, update: projectUpdate, findMany: vi.fn() } } }));

import { POST } from "@/app/api/projects/route";
import { PATCH } from "@/app/api/projects/[id]/route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
});

describe("POST /api/projects - baseOnly", () => {
  it("cria com baseOnly true quando informado", async () => {
    projectCreate.mockResolvedValue({ id: "p1" });
    await POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "X", baseOnly: true }) }));
    expect(projectCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ baseOnly: true }) });
  });

  it("sem informar, nao manda baseOnly (usa o default do schema)", async () => {
    projectCreate.mockResolvedValue({ id: "p1" });
    await POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "X" }) }));
    expect(projectCreate).toHaveBeenCalledWith({ data: expect.not.objectContaining({ baseOnly: expect.anything() }) });
  });
});

describe("PATCH /api/projects/[id] - baseOnly", () => {
  it("liga/desliga o toggle", async () => {
    projectFindUnique.mockResolvedValue({ id: "p1", ownerId: "u1" });
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectUpdate.mockResolvedValue({ id: "p1", baseOnly: true });
    const res = await PATCH(
      new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseOnly: true }) }),
      { params: Promise.resolve({ id: "p1" }) }
    );
    expect(res.status).toBe(200);
    expect(projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { baseOnly: true } });
  });
});
