import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ getBlingConnectionStatus: vi.fn() }));
vi.mock("@/lib/bling-import", () => ({ listBlingProducts: vi.fn(), importBlingProducts: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));
vi.mock("@/lib/client-account-db", () => ({
  checkImportAllowance: vi.fn(),
  accountIdForProject: vi.fn(),
  getAccountUsage: vi.fn(),
}));

import { GET, POST } from "@/app/api/import/bling/route";
import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { listBlingProducts, importBlingProducts } from "@/lib/bling-import";
import { gateProjectMutation } from "@/lib/client-gate";
import { checkImportAllowance, accountIdForProject, getAccountUsage } from "@/lib/client-account-db";

const usuario = { id: "u1", role: "operador", email: "robo@exemplo" };
const projetoBling = { id: "proj1", ownerId: "u1", erp: "bling" };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(getCurrentProject).mockReset();
  vi.mocked(getBlingConnectionStatus).mockReset();
  vi.mocked(listBlingProducts).mockReset();
  vi.mocked(importBlingProducts).mockReset();
  // Por padrao o projeto e interno / conta ativa: gate e disponibilidade liberam.
  vi.mocked(gateProjectMutation).mockReset().mockResolvedValue(null);
  vi.mocked(checkImportAllowance).mockReset().mockResolvedValue({ allowed: true });
  vi.mocked(accountIdForProject).mockReset().mockResolvedValue(null);
  vi.mocked(getAccountUsage).mockReset().mockResolvedValue(null);
});

describe("GET /api/import/bling", () => {
  it("sem projeto selecionado: 400", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(400);
  });

  it("nao conectado: connected=false", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: false } as any);
    const res = await GET();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: false });
    expect(listBlingProducts).not.toHaveBeenCalled();
  });

  it("conectado: connected=true, sem chamar o Bling", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    const res = await GET();
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, connected: true });
    expect(listBlingProducts).not.toHaveBeenCalled();
  });
});

const mockRequest = (body: any = {}): Request => {
  return {
    json: async () => body,
  } as unknown as Request;
};

describe("POST /api/import/bling", () => {
  it("sem projeto selecionado: 400", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const res = await POST(mockRequest());
    expect(res.status).toBe(400);
  });

  it("projeto nao-Bling: 409", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue({ ...projetoBling, erp: "olist" } as any);
    const res = await POST(mockRequest());
    expect(res.status).toBe(409);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("nao conectado: 409", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: false } as any);
    const res = await POST(mockRequest());
    expect(res.status).toBe(409);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem importar", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(gateProjectMutation).mockResolvedValue(
      NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 })
    );
    const res = await POST(mockRequest());
    expect(res.status).toBe(403);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("sem cadastro disponivel: 403 com o erro da disponibilidade", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(checkImportAllowance).mockResolvedValue({ allowed: false, error: "Sem cadastros suficientes" });
    const res = await POST(mockRequest());
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false, error: "Sem cadastros suficientes" });
    expect(checkImportAllowance).toHaveBeenCalledWith("proj1", 1);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("importa e devolve o resumo", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(importBlingProducts).mockResolvedValue({
      created: 2,
      updated: 1,
      products: { created: 1, updated: 0 },
      variations: { created: 1, updated: 1 },
      skipped: 0,
      imagesImported: 0,
      errors: [],
      notImported: 0,
      notFoundCodes: []
    });
    const res = await POST(mockRequest());
    const data = await res.json();
    expect(data).toMatchObject({
      ok: true,
      created: 2,
      updated: 1,
      products: { created: 1, updated: 0 },
      variations: { created: 1, updated: 1 },
      skipped: 0,
      errors: []
    });
  });

  it("conta cliente: passa o teto de cadastros (importAvailable) para o import", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(accountIdForProject).mockResolvedValue("acc1");
    vi.mocked(getAccountUsage).mockResolvedValue({ importAvailable: 7 } as any);
    vi.mocked(importBlingProducts).mockResolvedValue({
      created: 7, updated: 0, products: { created: 7, updated: 0 }, variations: { created: 0, updated: 0 },
      skipped: 0, imagesImported: 0, errors: [], notImported: 12,
      limitMessage: "Importação parada no limite do plano: 7 cadastro(s) disponível(is).",
      notFoundCodes: []
    });
    const res = await POST(mockRequest());
    const data = await res.json();
    expect(importBlingProducts).toHaveBeenCalledWith("proj1", { maxNewProducts: 7, codes: undefined });
    expect(data).toMatchObject({ ok: true, notImported: 12 });
    expect(data.limitMessage).toMatch(/limite do plano/);
  });

  it("projeto interno: importa sem teto", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(importBlingProducts).mockResolvedValue({
      created: 1, updated: 0, products: { created: 1, updated: 0 }, variations: { created: 0, updated: 0 },
      skipped: 0, imagesImported: 0, errors: [], notImported: 0, notFoundCodes: []
    });
    await POST(mockRequest());
    expect(importBlingProducts).toHaveBeenCalledWith("proj1", { maxNewProducts: null, codes: undefined });
    expect(getAccountUsage).not.toHaveBeenCalled();
  });

  it("codes com numeros em vez de strings: 400 sem importar (nao cai pra importacao cheia)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    const res = await POST(mockRequest({ codes: [1234, 5678] }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("codes como string (nao array): 400 sem importar", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    const res = await POST(mockRequest({ codes: "ABC-1" }));
    expect(res.status).toBe(400);
    expect(importBlingProducts).not.toHaveBeenCalled();
  });

  it("codes: null explicito preserva o comportamento atual (importa tudo, sem 400)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(importBlingProducts).mockResolvedValue({
      created: 1, updated: 0, products: { created: 1, updated: 0 }, variations: { created: 0, updated: 0 },
      skipped: 0, imagesImported: 0, errors: [], notImported: 0, notFoundCodes: []
    });
    const res = await POST(mockRequest({ codes: null }));
    expect(res.status).toBe(200);
    expect(importBlingProducts).toHaveBeenCalledWith("proj1", { maxNewProducts: null, codes: undefined });
  });

  it("importBlingProducts lanca: 500 com a mensagem de erro", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(getCurrentProject).mockResolvedValue(projetoBling as any);
    vi.mocked(getBlingConnectionStatus).mockResolvedValue({ connected: true } as any);
    vi.mocked(importBlingProducts).mockRejectedValue(new Error("boom"));
    const res = await POST(mockRequest());
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data).toMatchObject({ ok: false, error: "boom" });
  });
});
