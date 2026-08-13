import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isCliente: (user: { role?: string } | null) => user?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  productReviewFindUnique,
  projectFindUnique,
  barcodeFindFirst,
  barcodeUpdateMany,
  productReviewUpdateMany,
  transaction
} = vi.hoisted(() => ({
  productReviewFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  barcodeFindFirst: vi.fn(),
  barcodeUpdateMany: vi.fn(),
  productReviewUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productReviewFindUnique, updateMany: productReviewUpdateMany },
    project: { findUnique: projectFindUnique },
    barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/[id]/barcode/assign/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto X" };
const productSemGtin = { id: "review-1", projectId: "project-1", sku: "SKU-1", gtin: null };

function request() {
  return new Request("http://localhost/api/products/review-1/barcode/assign", { method: "POST" });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  productReviewFindUnique.mockReset();
  projectFindUnique.mockReset();
  barcodeFindFirst.mockReset();
  barcodeUpdateMany.mockReset();
  productReviewUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany },
    productReview: { updateMany: productReviewUpdateMany }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  productReviewFindUnique.mockResolvedValue(productSemGtin);
  productReviewUpdateMany.mockResolvedValue({ count: 1 });
});

describe("POST /api/products/[id]/barcode/assign", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(401);
  });

  it("usuario cliente nao pode atribuir codigo -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...user, role: "cliente" } as never);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(403);
    expect(productReviewFindUnique).not.toHaveBeenCalled();
  });

  it("produto nao encontrado -> 404", async () => {
    productReviewFindUnique.mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(404);
  });

  it("sem acesso ao projeto -> 403", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(403);
  });

  it("produto ja tem gtin -> 400, nao mexe no pool", async () => {
    productReviewFindUnique.mockResolvedValue({ ...productSemGtin, gtin: "7891234500000" });
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(400);
    expect(barcodeFindFirst).not.toHaveBeenCalled();
  });

  it("pool vazio -> 409", async () => {
    barcodeFindFirst.mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();
    expect(response.status).toBe(409);
    expect(payload.ok).toBe(false);
  });

  it("atribui o codigo disponivel mais antigo e grava no produto", async () => {
    barcodeFindFirst.mockResolvedValue({ id: "code-1", code: "7891234567890" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, code: "7891234567890" });
    expect(barcodeFindFirst).toHaveBeenCalledWith({
      where: { status: "available" },
      orderBy: { importedAt: "asc" }
    });
    expect(barcodeUpdateMany).toHaveBeenCalledWith({
      where: { id: "code-1", status: "available" },
      data: expect.objectContaining({
        status: "assigned",
        assignedProductReviewId: "review-1",
        assignedProductSku: "SKU-1",
        assignedProjectId: "project-1",
        assignedProjectName: "Projeto X",
        assignedByUserId: "user-1",
        assignedByUserEmail: "user@example.com"
      })
    });
    expect(productReviewUpdateMany).toHaveBeenCalledWith({
      where: { id: "review-1", gtin: null },
      data: { gtin: "7891234567890", rawSpreadsheetData: JSON.stringify({ GTIN: "7891234567890" }) }
    });
  });

  it("mescla o gtin atribuido no rawSpreadsheetData preservando campos existentes", async () => {
    productReviewFindUnique.mockResolvedValue({
      ...productSemGtin,
      rawSpreadsheetData: JSON.stringify({ Nome: "Produto teste" })
    });
    barcodeFindFirst.mockResolvedValue({ id: "code-1", code: "7891234567890" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(200);
    expect(productReviewUpdateMany).toHaveBeenCalledWith({
      where: { id: "review-1", gtin: null },
      data: {
        gtin: "7891234567890",
        rawSpreadsheetData: JSON.stringify({ Nome: "Produto teste", GTIN: "7891234567890" })
      }
    });
  });

  it("corrida: primeiro codigo ja foi pego por outro operador -> tenta o proximo", async () => {
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234567890" })
      .mockResolvedValueOnce({ id: "code-2", code: "7891234567891" });
    barcodeUpdateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, code: "7891234567891" });
    expect(barcodeFindFirst).toHaveBeenCalledTimes(2);
    expect(productReviewUpdateMany).toHaveBeenCalledWith({
      where: { id: "review-1", gtin: null },
      data: { gtin: "7891234567891", rawSpreadsheetData: JSON.stringify({ GTIN: "7891234567891" }) }
    });
  });

  it("corrida no mesmo produto: gtin foi gravado por outra requisicao entre a atribuicao e a gravacao -> devolve o codigo ao pool e retorna 409", async () => {
    barcodeFindFirst.mockResolvedValue({ id: "code-1", code: "7891234567890" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });
    productReviewUpdateMany.mockResolvedValue({ count: 0 });
    const barcodeUpdate = vi.fn().mockResolvedValue({});
    transaction.mockImplementation(async (
      callback: (database: Record<string, unknown>) => Promise<unknown>
    ) => callback({
      barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany, update: barcodeUpdate },
      productReview: { updateMany: productReviewUpdateMany }
    }));

    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.ok).toBe(false);
    expect(barcodeUpdate).toHaveBeenCalledWith({
      where: { id: "code-1" },
      data: {
        status: "available",
        assignedAt: null,
        assignedProductReviewId: null,
        assignedProductSku: null,
        assignedProjectId: null,
        assignedProjectName: null,
        assignedByUserId: null,
        assignedByUserEmail: null
      }
    });
  });
});
