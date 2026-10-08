import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique, collaboratorFindUnique, getSessionUser } = vi.hoisted(() => ({
  findUnique: vi.fn(), collaboratorFindUnique: vi.fn(), getSessionUser: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findUnique }, projectCollaborator: { findUnique: collaboratorFindUnique } } }));
vi.mock("@/lib/session", () => ({ getSessionUser, isAdmin: (user: any) => user?.role === "admin", isCliente: (user: any) => user?.role === "cliente" }));
import { GET } from "@/app/api/products/[id]/text-editor/route";

const context = { params: Promise.resolve({ id: "p1" }) };
const request = new Request("http://localhost/api/products/p1/text-editor");

beforeEach(() => {
  vi.resetAllMocks();
  getSessionUser.mockResolvedValue({ id: "u1", role: "operador" });
  collaboratorFindUnique.mockResolvedValue(null);
});

describe("dados sob demanda do editor de texto", () => {
  it("recusa uma sessão ausente antes de consultar o produto", async () => {
    getSessionUser.mockResolvedValue(null);
    const response = await GET(request, context);
    expect(response.status).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it.each([null, { id: "p1", project: null }, { id: "p1", project: { id: "proj", ownerId: "outro" } },
    { id: "p1", project: { id: "proj", ownerId: "u1", deletedAt: new Date() } }
  ])("não entrega texto de um produto sem acesso ou excluído (%j)", async (product) => {
    findUnique.mockResolvedValue(product);
    const response = await GET(request, context);
    expect(response.status).toBe(404);
    expect(await response.json()).not.toHaveProperty("product");
  });

  it("entrega texto e foto da decisão confirmada ao abrir o editor, sem expor dados do projeto", async () => {
    findUnique.mockResolvedValue({ id: "p1", originalName: "Radiador", project: { id: "proj", ownerId: "u1", deletedAt: null, archivedAt: null },
      decisions: [{ id: "d1", decision: "confirmed", candidateId: "chosen", candidate: { id: "chosen", pictures: "[]", imageUrl: "https://example.com/chosen.jpg" } }],
      aiGenerations: [{ titleSeo: "Título atual", descriptionHtml: "<p>Descrição atual</p>" }]
    });
    const response = await GET(request, context);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.product.aiGenerations[0]).toEqual({ titleSeo: "Título atual", descriptionHtml: "<p>Descrição atual</p>" });
    expect(body.product.decisions[0].candidate.id).toBe("chosen");
    expect(body.product).not.toHaveProperty("project");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});
