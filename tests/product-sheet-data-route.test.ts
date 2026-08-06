import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  productReviewFindUnique,
  projectFindUnique,
  productReviewUpdate,
  approvalUpdateMany,
  transaction
} = vi.hoisted(() => ({
  productReviewFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  productReviewUpdate: vi.fn(),
  approvalUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productReviewFindUnique, update: productReviewUpdate },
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
  projectFindUnique.mockReset();
  productReviewUpdate.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    productReview: { update: productReviewUpdate },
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
