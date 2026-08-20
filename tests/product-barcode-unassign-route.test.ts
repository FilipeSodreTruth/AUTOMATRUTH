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
  barcodeUpdate,
  productReviewUpdate,
  transaction
} = vi.hoisted(() => ({
  productReviewFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  barcodeFindFirst: vi.fn(),
  barcodeUpdate: vi.fn(),
  productReviewUpdate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productReviewFindUnique, update: productReviewUpdate },
    project: { findUnique: projectFindUnique },
    barcodePoolCode: { findFirst: barcodeFindFirst, update: barcodeUpdate },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/[id]/barcode/unassign/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto X" };
const productComGtin = { id: "review-1", projectId: "project-1", sku: "SKU-1", gtin: "7891234567890", rawSpreadsheetData: null };

function request() {
  return new Request("http://localhost/api/products/review-1/barcode/unassign", { method: "POST" });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  productReviewFindUnique.mockReset();
  projectFindUnique.mockReset();
  barcodeFindFirst.mockReset();
  barcodeUpdate.mockReset();
  productReviewUpdate.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    barcodePoolCode: { findFirst: barcodeFindFirst, update: barcodeUpdate },
    productReview: { update: productReviewUpdate }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
  productReviewFindUnique.mockResolvedValue(productComGtin);
  barcodeUpdate.mockResolvedValue({});
  productReviewUpdate.mockResolvedValue({});
});

describe("POST /api/products/[id]/barcode/unassign", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(401);
  });

  it("usuario cliente nao pode remover codigo -> 403", async () => {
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

  it("produto sem gtin -> 400, nao mexe no pool", async () => {
    productReviewFindUnique.mockResolvedValue({ ...productComGtin, gtin: null });
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(400);
    expect(barcodeFindFirst).not.toHaveBeenCalled();
  });

  it("gtin nao veio do pool (nenhum BarcodePoolCode ligado a este produto) -> 400, nao mexe em nada", async () => {
    barcodeFindFirst.mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();
    expect(response.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(barcodeUpdate).not.toHaveBeenCalled();
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });

  it("gtin foi trocado a mao depois da atribuicao do pool, o code nao bate mais -> 400, nao mexe em nada", async () => {
    // BarcodePoolCode ainda tem assignedProductReviewId apontando pra este produto
    // (nada limpa esse vinculo quando o GTIN e editado a mao em "Editar dados da
    // planilha"), mas o `code` do registro do pool nao e mais igual ao gtin ATUAL
    // do produto - um findFirst real com o filtro `code: product.gtin` nao acharia
    // essa linha, entao o mock reflete isso retornando null.
    barcodeFindFirst.mockResolvedValue(null);
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();
    expect(response.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(barcodeUpdate).not.toHaveBeenCalled();
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });

  it("devolve o codigo ao pool e limpa o gtin do produto", async () => {
    barcodeFindFirst.mockResolvedValue({ id: "code-1", code: "7891234567890" });
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(barcodeFindFirst).toHaveBeenCalledWith({
      where: { assignedProductReviewId: "review-1", status: "assigned", code: productComGtin.gtin }
    });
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
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: { gtin: null, rawSpreadsheetData: "{}" }
    });
  });

  it("limpa so a chave GTIN do rawSpreadsheetData, preserva os demais campos", async () => {
    productReviewFindUnique.mockResolvedValue({
      ...productComGtin,
      rawSpreadsheetData: JSON.stringify({ Nome: "Produto teste", GTIN: "7891234567890" })
    });
    barcodeFindFirst.mockResolvedValue({ id: "code-1", code: "7891234567890" });
    const response = await POST(request(), { params: Promise.resolve({ id: "review-1" }) });
    expect(response.status).toBe(200);
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: { gtin: null, rawSpreadsheetData: JSON.stringify({ Nome: "Produto teste" }) }
    });
  });
});
