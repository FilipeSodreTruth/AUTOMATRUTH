import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (user: any) => user?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));

const {
  productReviewFindMany,
  productReviewUpdateMany,
  barcodeFindFirst,
  barcodeUpdateMany,
  barcodeUpdate,
  transaction
} = vi.hoisted(() => ({
  productReviewFindMany: vi.fn(),
  productReviewUpdateMany: vi.fn(),
  barcodeFindFirst: vi.fn(),
  barcodeUpdateMany: vi.fn(),
  barcodeUpdate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findMany: productReviewFindMany, updateMany: productReviewUpdateMany },
    barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany, update: barcodeUpdate },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/barcode/assign-bulk/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const operator = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", name: "Projeto X" };

function request() {
  return new Request("http://localhost/api/products/barcode/assign-bulk", { method: "POST" });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(getCurrentProject).mockReset();
  productReviewFindMany.mockReset();
  productReviewUpdateMany.mockReset();
  barcodeFindFirst.mockReset();
  barcodeUpdateMany.mockReset();
  barcodeUpdate.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany, update: barcodeUpdate },
    productReview: { updateMany: productReviewUpdateMany }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(operator as never);
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
});

describe("POST /api/products/barcode/assign-bulk", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST();
    expect(response.status).toBe(401);
  });

  it("cliente nao pode atribuir em massa -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...operator, role: "cliente" } as never);
    const response = await POST();
    expect(response.status).toBe(403);
    expect(getCurrentProject).not.toHaveBeenCalled();
  });

  it("sem projeto selecionado -> 400", async () => {
    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const response = await POST();
    expect(response.status).toBe(400);
  });

  it("nenhum produto sem gtin -> nao mexe no pool, retorna 0/0", async () => {
    productReviewFindMany.mockResolvedValue([]);
    const response = await POST();
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, assigned: 0, total: 0, poolExhausted: false });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("pool com codigo pra todos -> atribui cada produto sem gtin do projeto", async () => {
    productReviewFindMany.mockResolvedValue([
      { id: "p1", sku: "SKU-1", projectId: "project-1", rawSpreadsheetData: null },
      { id: "p2", sku: "SKU-2", projectId: "project-1", rawSpreadsheetData: null }
    ]);
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234500001" })
      .mockResolvedValueOnce({ id: "code-2", code: "7891234500002" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });
    productReviewUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, assigned: 2, total: 2, poolExhausted: false });
    expect(productReviewFindMany).toHaveBeenCalledWith({
      where: {
        projectId: "project-1",
        gtin: null,
        OR: [{ relationType: null }, { relationType: { not: "parent" } }]
      },
      select: { id: true, sku: true, projectId: true, rawSpreadsheetData: true },
      orderBy: { createdAt: "asc" }
    });
  });

  it("produto pai fica de fora da query mesmo sem gtin - filtro e feito no banco", async () => {
    // O mock nao interpreta o `where` de verdade (isso e responsabilidade do
    // Postgres) - este teste so confirma que a query pede a exclusao certa.
    productReviewFindMany.mockResolvedValue([
      { id: "p1", sku: "SKU-1", projectId: "project-1", rawSpreadsheetData: null }
    ]);
    barcodeFindFirst.mockResolvedValueOnce({ id: "code-1", code: "7891234500001" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });
    productReviewUpdateMany.mockResolvedValue({ count: 1 });

    await POST();

    const whereArg = productReviewFindMany.mock.calls[0][0].where;
    expect(whereArg.OR).toEqual([{ relationType: null }, { relationType: { not: "parent" } }]);
  });

  it("pool esgota no meio do lote -> atribui o quanto der, para e avisa", async () => {
    productReviewFindMany.mockResolvedValue([
      { id: "p1", sku: "SKU-1", projectId: "project-1", rawSpreadsheetData: null },
      { id: "p2", sku: "SKU-2", projectId: "project-1", rawSpreadsheetData: null },
      { id: "p3", sku: "SKU-3", projectId: "project-1", rawSpreadsheetData: null }
    ]);
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234500001" }) // p1: unico codigo do pool
      .mockResolvedValueOnce(null); // p2: pool ja esgotou
    barcodeUpdateMany.mockResolvedValue({ count: 1 });
    productReviewUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST();
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, assigned: 1, total: 3, poolExhausted: true });
    // Para assim que esgota - nao tenta p3 (so 2 chamadas de transacao, nao 3).
    expect(transaction).toHaveBeenCalledTimes(2);
  });
});
