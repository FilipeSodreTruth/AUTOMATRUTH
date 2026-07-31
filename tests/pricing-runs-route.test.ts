import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(() => false),
  isCliente: (user: any) => user?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { pricingRun: { findUnique } }
}));

import { GET } from "@/app/api/pricing/runs/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const usuario = { id: "u1", role: "operador", email: "op@exemplo" };

function req(id: string | null) {
  const url = id
    ? `http://localhost/api/pricing/runs?id=${id}`
    : "http://localhost/api/pricing/runs";
  return new Request(url);
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isAdmin).mockReset();
  vi.mocked(isAdmin).mockReturnValue(false);
  vi.mocked(ensureProjectAccess).mockReset();
  findUnique.mockReset();
});

describe("GET /api/pricing/runs", () => {
  it("nao autenticado: 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const res = await GET(req("run1"));
    expect(res.status).toBe(401);
  });

  it("sem id: 400", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    const res = await GET(req(null));
    expect(res.status).toBe(400);
  });

  it("rodada inexistente: 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(null);
    const res = await GET(req("run1"));
    expect(res.status).toBe(404);
  });

  it("rodada com projeto: usa ensureProjectAccess e nega quando o usuario nao acessa o projeto", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    findUnique.mockResolvedValue({
      id: "run1",
      status: "processing",
      totalRows: 10,
      processedRows: 4,
      okRows: 3,
      errorRows: 1,
      skippedRows: 0,
      userId: "outro-usuario",
      project: { id: "proj1", ownerId: "outro-usuario" }
    });

    const res = await GET(req("run1"));

    expect(ensureProjectAccess).toHaveBeenCalledWith(usuario, { id: "proj1", ownerId: "outro-usuario" });
    expect(res.status).toBe(404);
  });

  it("rodada sem projeto: dono ve o progresso, outro usuario nao-admin recebe 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue({
      id: "run1",
      status: "processing",
      totalRows: 10,
      processedRows: 4,
      okRows: 3,
      errorRows: 1,
      skippedRows: 0,
      userId: "u1",
      project: null
    });

    const res = await GET(req("run1"));
    const body = await res.json();

    expect(ensureProjectAccess).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      id: "run1",
      status: "processing",
      totalRows: 10,
      processedRows: 4,
      okRows: 3,
      errorRows: 1,
      skippedRows: 0
    });
  });

  it("rodada com projeto acessivel: devolve o progresso completo", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    findUnique.mockResolvedValue({
      id: "run1",
      status: "completed_with_errors",
      totalRows: 17,
      processedRows: 17,
      okRows: 15,
      errorRows: 2,
      skippedRows: 1,
      userId: "u1",
      project: { id: "proj1", ownerId: "u1" }
    });

    const res = await GET(req("run1"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      ok: true,
      status: "completed_with_errors",
      totalRows: 17,
      processedRows: 17,
      okRows: 15,
      errorRows: 2,
      skippedRows: 1
    });
  });
});
