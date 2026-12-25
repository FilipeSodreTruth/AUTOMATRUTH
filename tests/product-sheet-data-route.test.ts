import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  productReviewFindUnique,
  productReviewFindFirst,
  productReviewCount,
  projectFindUnique,
  productReviewUpdate,
  productReviewUpdateMany,
  approvalUpdateMany,
  transaction
} = vi.hoisted(() => ({
  productReviewFindUnique: vi.fn(),
  productReviewFindFirst: vi.fn(),
  productReviewCount: vi.fn(),
  projectFindUnique: vi.fn(),
  productReviewUpdate: vi.fn(),
  productReviewUpdateMany: vi.fn(),
  approvalUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productReviewFindUnique, findFirst: productReviewFindFirst, count: productReviewCount, update: productReviewUpdate },
    project: { findUnique: projectFindUnique },
    marketplacePriceApproval: { updateMany: approvalUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/[id]/sheet-data/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };
const baseProductReview = {
  id: "review-1",
  projectId: "project-1",
  originalName: "Produto teste",
  cost: 45.79,
  rawSpreadsheetData: JSON.stringify({ Custo: 45.79, Outro: "valor" })
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/products/review-1/sheet-data", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  productReviewFindUnique.mockReset();
  productReviewFindFirst.mockReset();
  productReviewCount.mockReset();
  projectFindUnique.mockReset();
  productReviewUpdate.mockReset();
  productReviewUpdateMany.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    productReview: { update: productReviewUpdate, updateMany: productReviewUpdateMany, findFirst: productReviewFindFirst, count: productReviewCount },
    marketplacePriceApproval: { updateMany: approvalUpdateMany }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
});

describe("POST /api/products/[id]/sheet-data - campo cost", () => {
  it("aceita custo em formato BR, grava a coluna + rawSpreadsheetData.Custo", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    const response = await POST(request({ cost: "48,50" }), {
      params: Promise.resolve({ id: "review-1" })
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: expect.objectContaining({
        cost: 48.5,
        rawSpreadsheetData: JSON.stringify({ Custo: 48.5, Outro: "valor" })
      })
    });
  });

  it("custo mudou -> invalida aprovacoes aprovadas do produto", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await POST(request({ cost: 48.5 }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: { productReviewId: "review-1", status: "approved" },
      data: { status: "stale", invalidatedAt: expect.any(Date) }
    });
  });

  it("custo igual ao atual -> nao invalida aprovacoes", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await POST(request({ cost: 45.79 }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalled();
  });

  it("campo que nao e cost (ex: price) continua sem invalidar aprovacoes", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await POST(request({ price: "199,90" }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: expect.objectContaining({ price: 199.9 })
    });
  });

  it("sem campo cost no body -> nao mexe no custo nem invalida nada", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await POST(request({ originalName: "Novo nome" }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    const [call] = productReviewUpdate.mock.calls;
    expect(call[0].data).not.toHaveProperty("cost");
  });

  it("cost vazio explicito com alias 'custo' minusculo em rawSpreadsheetData -> apaga Custo e o alias, nao grava null", async () => {
    const productWithAliasCost = {
      id: "review-1",
      projectId: "project-1",
      originalName: "Produto teste",
      cost: null,
      rawSpreadsheetData: JSON.stringify({ custo: 45.79, Outro: "valor" })
    };
    productReviewFindUnique.mockResolvedValue(productWithAliasCost);

    const response = await POST(request({ cost: "" }), {
      params: Promise.resolve({ id: "review-1" })
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: expect.objectContaining({
        cost: null,
        rawSpreadsheetData: JSON.stringify({ Outro: "valor" })
      })
    });
  });
});

describe("POST /api/products/[id]/sheet-data - troca de SKU", () => {
  // Variacao aponta pro pai por parentSku (string, sem FK): sem a cascata,
  // renomear o SKU de um pai orfanava as filhas em silencio.
  it("SKU do pai mudou -> renomeia o parentSku das variacoes do projeto", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, sku: "PAI-1" });

    await POST(request({ sku: "PAI-2" }), { params: Promise.resolve({ id: "review-1" }) });

    expect(productReviewUpdateMany).toHaveBeenCalledWith({
      where: { projectId: "project-1", parentSku: "PAI-1" },
      data: { parentSku: "PAI-2" }
    });
  });

  it("SKU igual ao atual -> nao toca nas variacoes", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, sku: "PAI-1" });

    await POST(request({ sku: "PAI-1" }), { params: Promise.resolve({ id: "review-1" }) });

    expect(productReviewUpdateMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/products/[id]/sheet-data - tipo do produto", () => {
  it("converte para Produto Principal e limpa eventual SKU pai", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, relationType: "simple", parentSku: "ANTIGO" });

    const response = await POST(request({ relationType: "parent" }), { params: Promise.resolve({ id: "review-1" }) });

    expect(response.status).toBe(200);
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: expect.objectContaining({
        relationType: "parent",
        parentSku: null,
        rawSpreadsheetData: JSON.stringify({ Custo: 45.79, Outro: "valor", "Tipo de Produto": "Produto Principal" })
      })
    });
  });

  it("exige um SKU de Produto Principal válido para marcar como variação", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, sku: "FILHA", relationType: "simple" });
    productReviewFindFirst.mockResolvedValue(null);

    const response = await POST(request({ relationType: "variation", parentSku: "PAI-404" }), { params: Promise.resolve({ id: "review-1" }) });

    expect(response.status).toBe(400);
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });

  it("salva o vínculo pai e atualiza os dados da planilha ao marcar como variação", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, sku: "FILHA", relationType: "simple" });
    productReviewFindFirst.mockResolvedValue({ id: "parent-review" });

    const response = await POST(request({ relationType: "variation", parentSku: "PAI-1" }), { params: Promise.resolve({ id: "review-1" }) });

    expect(response.status).toBe(200);
    expect(productReviewFindFirst).toHaveBeenCalledWith({
      where: { sku: "PAI-1", relationType: "parent", projectId: "project-1", id: { not: "review-1" } },
      select: { id: true }
    });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: expect.objectContaining({
        relationType: "variation",
        parentSku: "PAI-1",
        rawSpreadsheetData: JSON.stringify({ Custo: 45.79, Outro: "valor", "Tipo de Produto": "Variação", CodigoPai: "PAI-1" })
      })
    });
  });

  it("impede mudar para Simples enquanto o produto ainda tem variações", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, sku: "PAI-1", relationType: "parent" });
    productReviewCount.mockResolvedValue(2);

    const response = await POST(request({ relationType: "simple" }), { params: Promise.resolve({ id: "review-1" }) });

    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("2 variação(ões)");
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });
});

describe("atributos separados do nome da variação", () => {
  it("grava só o atributo normalizado e preserva nome, custo e demais dados", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, relationType: "variation" });
    const response = await POST(request({ blingAttributes: " Cor: Branco ; Tamanho: 33 " }), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(200);
    const data = productReviewUpdate.mock.calls[0][0].data;
    expect(JSON.parse(data.rawSpreadsheetData)).toEqual({ Custo: 45.79, Outro: "valor", BlingVariationAttributes: "Cor:Branco;Tamanho:33" });
    expect(data).not.toHaveProperty("originalName");
    expect(data).not.toHaveProperty("cost");
  });

  it("recusa formato inválido sem escrever", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, relationType: "variation" });
    const response = await POST(request({ blingAttributes: "Branco 33" }), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(400);
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });

  it("limpa o override para voltar ao automático", async () => {
    productReviewFindUnique.mockResolvedValue({ ...baseProductReview, relationType: "variation", rawSpreadsheetData: JSON.stringify({ Outro: "valor", BlingVariationAttributes: "Cor:Preto" }) });
    await POST(request({ blingAttributes: "" }), { params: Promise.resolve({ id: "review-1" }) });
    expect(JSON.parse(productReviewUpdate.mock.calls[0][0].data.rawSpreadsheetData)).toEqual({ Outro: "valor" });
  });
});
