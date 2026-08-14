import { describe, expect, it, vi, beforeEach } from "vitest";

// ensureProjectAccess (lib/project-context.ts) tambem importa isAdmin deste
// modulo, e desde que ganhou o fallback de colaborador tambem consulta
// prisma.projectCollaborator; sem mocka-los aqui o mock fica incompleto e a
// chamada quebra.
const { findMany, findUnique, collaboratorFindUnique } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  collaboratorFindUnique: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));
vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findMany }, project: { findUnique }, projectCollaborator: { findUnique: collaboratorFindUnique } }
}));

import { GET } from "@/app/api/products/route";
import { getSessionUser } from "@/lib/session";

const usuario = { id: "u1", role: "operador", email: "robo@exemplo" };

beforeEach(() => {
  findMany.mockReset();
  findUnique.mockReset();
  collaboratorFindUnique.mockReset();
  collaboratorFindUnique.mockResolvedValue(null); // por padrao, sem colaboracao
  vi.mocked(getSessionUser).mockReset();
});

describe("GET /api/products", () => {
  it("exige projectId", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    const resposta = await GET(new Request("http://localhost/api/products"));
    expect(resposta.status).toBe(400);
  });

  it("nega acesso a projeto de outro dono", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue({ id: "proj1", ownerId: "outro" } as any);
    const resposta = await GET(new Request("http://localhost/api/products?projectId=proj1"));
    expect(resposta.status).toBe(403);
  });

  it("projeto inexistente: 404", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue(null);
    const resposta = await GET(new Request("http://localhost/api/products?projectId=proj1"));
    expect(resposta.status).toBe(404);
  });

  it("projeto na lixeira (deletedAt preenchido): mesmo status que projeto inexistente", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue({ id: "proj1", ownerId: "u1", deletedAt: new Date() } as any);
    const resposta = await GET(new Request("http://localhost/api/products?projectId=proj1"));
    expect(resposta.status).toBe(404);
  });

  it("projeto arquivado (archivedAt preenchido): mesmo status que projeto inexistente", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue({ id: "proj1", ownerId: "u1", archivedAt: new Date() } as any);
    const resposta = await GET(new Request("http://localhost/api/products?projectId=proj1"));
    expect(resposta.status).toBe(404);
  });

  it("devolve os produtos com o texto mais recente achatado", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    findUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" } as any);
    findMany.mockResolvedValue([
      {
        id: "p1",
        rowId: "L1",
        sku: "ABC",
        parentSku: null,
        originalName: "Mangueira",
        status: "ai_generated",
        rawSpreadsheetData: '{"NCM":"39173290"}',
        aiGenerations: [{ titleSeo: "T", descriptionHtml: "<p>D</p>" }],
        webhookLogs: [{ payload: '{"observation":"tubo preto"}' }]
      }
    ] as any);

    const resposta = await GET(new Request("http://localhost/api/products?projectId=proj1"));
    const corpo = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(corpo.products[0]).toMatchObject({
      id: "p1",
      titleSeo: "T",
      descriptionHtml: "<p>D</p>",
      spreadsheetData: { NCM: "39173290" },
      visualObservation: "tubo preto"
    });
  });

  describe("clamp de limit", () => {
    it.each([
      ["ausente", undefined, 50],
      ["string vazia", "", 50],
      ["zero", "0", 50],
      ["negativo", "-5", 1],
      ["nao numerico", "abc", 50],
      ["acima do maximo", "999999", 500]
    ])("limit=%s vira take=%i", async (_descricao, valor, esperado) => {
      vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
      findUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" } as any);
      findMany.mockResolvedValue([]);

      const query = valor === undefined ? "" : `&limit=${valor}`;
      await GET(new Request(`http://localhost/api/products?projectId=proj1${query}`));

      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ take: esperado }));
    });

    it("limit fracionario (1.5) chega inteiro ao prisma", async () => {
      vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
      findUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" } as any);
      findMany.mockResolvedValue([]);

      await GET(new Request("http://localhost/api/products?projectId=proj1&limit=1.5"));

      const chamada = findMany.mock.calls[0][0];
      expect(Number.isInteger(chamada.take)).toBe(true);
    });
  });
});
