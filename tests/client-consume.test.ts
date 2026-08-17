import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted() garante que as fns existem ANTES do vi.mock() hoistado pelo vitest.
const { findUnique, create } = vi.hoisted(() => ({ findUnique: vi.fn(), create: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique },
    creditConsumption: { create },
  },
}));
import { maybeConsumeCredit } from "@/lib/client-consume";

beforeEach(() => { vi.clearAllMocks(); });

const agora = new Date();
const gen = { status: "ai_approved", titleSeo: "Titulo", descriptionHtml: "<p>d</p>", approvedByEmail: "c@x.com", approvedAt: agora, createdAt: agora, updatedAt: agora };
const foto = (slot: string, status = "approved") => ({ slot, status, updatedAt: agora });
const produto = (over: Record<string, unknown> = {}) => ({
  id: "p1", originalName: "Produto 1", projectId: "proj1", createdAt: agora, updatedAt: agora,
  ownImages: null,
  project: { name: "Projeto", owner: { clientAccountId: "acc1" } },
  aiGenerations: [gen],
  images: ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"].map((s) => foto(s)),
  ...over,
});

describe("maybeConsumeCredit", () => {
  it("produto de cliente finalizado: cria consumption com dados desnormalizados", async () => {
    findUnique.mockResolvedValue(produto());
    create.mockResolvedValue({ id: "c1" });
    expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: true });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ clientAccountId: "acc1", productReviewId: "p1", productName: "Produto 1", projectName: "Projeto", userEmail: "c@x.com" }),
    });
  });

  it("projeto sem conta cliente (interno): nao consome", async () => {
    findUnique.mockResolvedValue(produto({ project: { name: "Projeto", owner: { clientAccountId: null } } }));
    expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: false });
    expect(create).not.toHaveBeenCalled();
  });

  it("nao finalizado (so 3 fotos aprovadas): nao consome", async () => {
    findUnique.mockResolvedValue(produto({
      images: ["1-fundo-branco", "2-especificacoes", "3-avaliacoes"].map((s) => foto(s)),
    }));
    expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: false });
    expect(create).not.toHaveBeenCalled();
  });

  it("finalizado via fotos proprias: consome", async () => {
    findUnique.mockResolvedValue(produto({ images: [], ownImages: JSON.stringify(["a", "b", "c", "d"]) }));
    create.mockResolvedValue({ id: "c2" });
    expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: true });
    expect(create).toHaveBeenCalledTimes(1);
  });

  // Ordem real das rotas own-images/extra-images: a copy e aprovada ANTES
  // (nao consome, faltam fotos) e as fotos entram DEPOIS - e o consumo tem que
  // acontecer na segunda chamada, feita pela rota de fotos.
  it("copy aprovada antes, fotos proprias depois: consome na chamada das fotos", async () => {
    findUnique.mockResolvedValueOnce(produto({ images: [], ownImages: null }));
    expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: false });
    expect(create).not.toHaveBeenCalled();

    findUnique.mockResolvedValueOnce(produto({ images: [], ownImages: JSON.stringify(["a", "b", "c", "d"]) }));
    create.mockResolvedValue({ id: "c3" });
    expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: true });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("copy aprovada antes, 4 fotos extras aprovadas depois: consome", async () => {
    findUnique.mockResolvedValue(produto({
      images: ["extra-1", "extra-2", "extra-3", "extra-4"].map((s) => foto(s)),
    }));
    create.mockResolvedValue({ id: "c4" });
    expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: true });
    expect(create).toHaveBeenCalledTimes(1);
  });

  // Regressao da Task 1: os slots 5/6 (imagem por referencia) sao opcionais e
  // NUNCA substituem os 4 principais - so existem 2 (nao 4), diferente das
  // fotos extras proprias ("extra-N"), que contam normalmente.
  it("3 slots principais + 2 slots de referencia aprovados: NAO consome (faltam os 4 principais)", async () => {
    findUnique.mockResolvedValue(produto({
      images: ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "5-referencia-1", "6-referencia-2"].map((s) => foto(s)),
    }));
    expect(await maybeConsumeCredit("p1", "c@x.com")).toEqual({ consumed: false });
    expect(create).not.toHaveBeenCalled();
  });

  it("ja consumido (P2002): retorna consumed false sem lancar", async () => {
    findUnique.mockResolvedValue(produto());
    create.mockRejectedValue({ code: "P2002" });
    await expect(maybeConsumeCredit("p1", "c@x.com")).resolves.toEqual({ consumed: false });
  });
});
