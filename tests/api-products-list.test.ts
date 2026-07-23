import { describe, expect, it, vi } from "vitest";

// canAccessProject (lib/project-context.ts) tambem importa isAdmin deste
// modulo; sem mocka-lo aqui o mock fica incompleto e a chamada quebra.
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: (user: any) => user?.role === "admin" }));
vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findMany: vi.fn() }, project: { findUnique: vi.fn() } }
}));

import { GET } from "@/app/api/products/route";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

const usuario = { id: "u1", role: "operador", email: "robo@exemplo" };

describe("GET /api/products", () => {
  it("exige projectId", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    const resposta = await GET(new Request("http://localhost/api/products"));
    expect(resposta.status).toBe(400);
  });

  it("nega acesso a projeto de outro dono", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(prisma.project.findUnique).mockResolvedValue({ id: "proj1", ownerId: "outro" } as any);
    const resposta = await GET(new Request("http://localhost/api/products?projectId=proj1"));
    expect(resposta.status).toBe(403);
  });

  it("devolve os produtos com o texto mais recente achatado", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(prisma.project.findUnique).mockResolvedValue({ id: "proj1", ownerId: "u1" } as any);
    vi.mocked(prisma.productReview.findMany).mockResolvedValue([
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

  it("trava limit negativo/absurdo dentro de [1, 500]", async () => {
    // Sem beforeEach/clearAllMocks neste arquivo: mock.calls acumula das
    // its anteriores, entao pega os indices pelo tamanho, nao por posicao fixa.
    vi.mocked(getSessionUser).mockResolvedValue(usuario as any);
    vi.mocked(prisma.project.findUnique).mockResolvedValue({ id: "proj1", ownerId: "u1" } as any);
    vi.mocked(prisma.productReview.findMany).mockResolvedValue([] as any);

    await GET(new Request("http://localhost/api/products?projectId=proj1&limit=-5"));
    const chamadaNegativa = vi.mocked(prisma.productReview.findMany).mock.calls.at(-1)![0];
    expect(chamadaNegativa).toMatchObject({ take: 1 });

    await GET(new Request("http://localhost/api/products?projectId=proj1&limit=999999"));
    const chamadaAbsurda = vi.mocked(prisma.productReview.findMany).mock.calls.at(-1)![0];
    expect(chamadaAbsurda).toMatchObject({ take: 500 });
  });
});
