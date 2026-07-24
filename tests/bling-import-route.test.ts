import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ getBlingConnectionStatus: vi.fn() }));
vi.mock("@/lib/bling-import", () => ({ listBlingProducts: vi.fn(), importBlingProducts: vi.fn() }));

import { GET, POST } from "@/app/api/import/bling/route";
import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { listBlingProducts, importBlingProducts } from "@/lib/bling-import";

const usuario = { id: "u1", role: "operador", email: "robo@exemplo" };
const projetoBling = { id: "proj1", ownerId: "u1", erp: "bling" };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(getCurrentProject).mockReset();
  vi.mocked(getBlingConnectionStatus).mockReset();
  vi.mocked(listBlingProducts).mockReset();
  vi.mocked(importBlingProducts).mockReset();
});

describe("GET /api/import/bling", () => {
  it("sem projeto selecionado: 400", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(400);
  });

  it("nao conectado: count=0 sem consultar o Bling", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: false } as any);
    const res = await GET();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: false, count: 0 });
    expect(listBlingProducts).not.toHaveBeenCalled();
  });

  it("conectado: retorna a contagem de produtos do Bling", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(listBlingProducts).mockResolvedValue([{ id: 1 }, { id: 2 }] as any);
    const res = await GET();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: true, count: 2 });
  });

  it("conectado mas o Bling falha ao listar: count=null com o erro exposto", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(listBlingProducts).mockRejectedValue(new Error("Falha ao listar produtos do Bling (HTTP 500)."));
    const res = await GET();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: true, count: null });
    expect(data.error).toMatch(/Falha ao listar/);
  });
});

describe("POST /api/import/bling", () => {
  it("sem projeto selecionado: 400", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const res = await POST();
    expect(res.status).toBe(400);
  });

  it("projeto nao-Bling: 409", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue({ ...projetoBling, erp: "olist" } as any);
    const res = await POST();
    expect(res.status).toBe(409);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("nao conectado: 409", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: false } as any);
    const res = await POST();
    expect(res.status).toBe(409);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("importa e devolve o resumo", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(importBlingProducts).mockResolvedValue({ created: 2, updated: 1, skipped: 0, errors: [] });
    const res = await POST();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, created: 2, updated: 1, skipped: 0, errors: [] });
  });

  it("importBlingProducts lanca: 500 com a mensagem de erro", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(importBlingProducts).mockRejectedValue(new Error("boom"));
    const res = await POST();
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data).toMatchObject({ ok: false, error: "boom" });
  });
});
