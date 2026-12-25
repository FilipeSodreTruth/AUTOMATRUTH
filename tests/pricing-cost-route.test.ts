import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("@/lib/session"), async (original) => ({ ...await original(), getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  resultFindUnique,
  resultUpdate,
  productReviewUpdate,
  approvalUpdateMany,
  transaction
} = vi.hoisted(() => ({
  resultFindUnique: vi.fn(),
  resultUpdate: vi.fn(),
  productReviewUpdate: vi.fn(),
  approvalUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingProductResult: { findUnique: resultFindUnique },
    $transaction: transaction
  }
}));

import { PUT } from "@/app/api/pricing/results/[id]/cost/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };
const baseResult = {
  id: "result-1",
  productReviewId: "review-1",
  pricingRun: { project },
  productReview: {
    id: "review-1",
    cost: 45.79,
    rawSpreadsheetData: JSON.stringify({ Custo: 45.79, Outro: "valor" })
  }
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/pricing/results/result-1/cost", {
    method: "PUT",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  resultFindUnique.mockReset();
  resultUpdate.mockReset();
  productReviewUpdate.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    pricingProductResult: { update: resultUpdate },
    productReview: { update: productReviewUpdate },
    marketplacePriceApproval: { updateMany: approvalUpdateMany }
  }));
});

describe("PUT /api/pricing/results/[id]/cost", () => {
  it("sem autorizacao nao atualiza nada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await PUT(request({ cost: 50 }), {
      params: Promise.resolve({ id: "result-1" })
    });

    expect(response.status).toBe(401);
    expect(resultFindUnique).not.toHaveBeenCalled();
  });

  it("rejeita custo invalido (zero, negativo ou nao numerico) sem consultar o banco", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);

    for (const cost of [0, -5, "abc", undefined]) {
      const response = await PUT(request({ cost }), {
        params: Promise.resolve({ id: "result-1" })
      });
      expect(response.status).toBe(400);
    }
    expect(resultFindUnique).not.toHaveBeenCalled();
  });

  it("404 quando o resultado nao existe ou o usuario nao tem acesso ao projeto", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    resultFindUnique.mockResolvedValue(baseResult);

    const response = await PUT(request({ cost: 50 }), {
      params: Promise.resolve({ id: "result-1" })
    });

    expect(response.status).toBe(404);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("aceita custo em formato BR, grava no resultado e no produto (coluna + rawSpreadsheetData)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    resultFindUnique.mockResolvedValue(baseResult);

    const response = await PUT(request({ cost: "48,50" }), {
      params: Promise.resolve({ id: "result-1" })
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, cost: 48.5 });
    expect(resultUpdate).toHaveBeenCalledWith({
      where: { id: "result-1" },
      data: { cost: 48.5 }
    });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: {
        cost: 48.5,
        rawSpreadsheetData: JSON.stringify({ Custo: 48.5, Outro: "valor" })
      }
    });
  });

  it("custo mudou -> invalida aprovacoes aprovadas do produto (qualquer marketplace)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    resultFindUnique.mockResolvedValue(baseResult);

    await PUT(request({ cost: 48.5 }), {
      params: Promise.resolve({ id: "result-1" })
    });

    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: { productReviewId: "review-1", status: "approved" },
      data: { status: "stale", invalidatedAt: expect.any(Date) }
    });
  });

  it("custo igual ao atual -> nao invalida aprovacoes (evita ruido em salvar sem mudar nada)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    resultFindUnique.mockResolvedValue(baseResult);

    await PUT(request({ cost: 45.79 }), {
      params: Promise.resolve({ id: "result-1" })
    });

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalled();
  });

  it("resultado sem productReviewId: atualiza so o resultado, nao tenta atualizar produto nem aprovacoes", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    resultFindUnique.mockResolvedValue({
      ...baseResult,
      productReviewId: null,
      productReview: null
    });

    const response = await PUT(request({ cost: 50 }), {
      params: Promise.resolve({ id: "result-1" })
    });

    expect(response.status).toBe(200);
    expect(resultUpdate).toHaveBeenCalledWith({
      where: { id: "result-1" },
      data: { cost: 50 }
    });
    expect(productReviewUpdate).not.toHaveBeenCalled();
    expect(approvalUpdateMany).not.toHaveBeenCalled();
  });
});
