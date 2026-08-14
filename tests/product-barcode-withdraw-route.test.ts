import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (user: any) => user?.role === "cliente" }));

const { barcodeFindFirst, barcodeUpdateMany, transaction } = vi.hoisted(() => ({
  barcodeFindFirst: vi.fn(),
  barcodeUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/barcode/withdraw/route";
import { getSessionUser } from "@/lib/session";

const operator = { id: "user-1", email: "user@example.com", role: "operador" };

function request(body: unknown) {
  return new Request("http://localhost/api/products/barcode/withdraw", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  barcodeFindFirst.mockReset();
  barcodeUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({ barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany } }));

  vi.mocked(getSessionUser).mockResolvedValue(operator as never);
});

describe("POST /api/products/barcode/withdraw", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(request({ projectName: "Loja X", quantity: 5 }));
    expect(response.status).toBe(401);
  });

  it("cliente nao pode retirar codigo -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...operator, role: "cliente" } as never);
    const response = await POST(request({ projectName: "Loja X", quantity: 5 }));
    expect(response.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("nome do projeto vazio -> 400", async () => {
    const response = await POST(request({ projectName: "   ", quantity: 5 }));
    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("quantidade invalida (zero, negativa ou nao inteira) -> 400", async () => {
    for (const quantity of [0, -1, 1.5, "abc"]) {
      const response = await POST(request({ projectName: "Loja X", quantity }));
      expect(response.status).toBe(400);
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it("pool com codigo pra todos -> retira a quantidade pedida, sem vincular produto/projeto interno", async () => {
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234500001" })
      .mockResolvedValueOnce({ id: "code-2", code: "7891234500002" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request({ projectName: "Loja Externa", quantity: 2 }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      codes: ["7891234500001", "7891234500002"],
      requested: 2,
      poolExhausted: false,
      failed: false
    });
    expect(barcodeUpdateMany).toHaveBeenCalledWith({
      where: { id: "code-1", status: "available" },
      data: {
        status: "assigned",
        assignedAt: expect.any(Date),
        assignedProjectName: "Loja Externa",
        assignedByUserId: "user-1",
        assignedByUserEmail: "user@example.com"
      }
    });
  });

  it("pool esgota no meio -> retira o quanto der, para e avisa", async () => {
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234500001" }) // item 1: unico codigo do pool
      .mockResolvedValueOnce(null); // item 2: pool ja esgotou
    barcodeUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request({ projectName: "Loja Externa", quantity: 3 }));
    const payload = await response.json();

    expect(payload).toEqual({
      ok: true,
      codes: ["7891234500001"],
      requested: 3,
      poolExhausted: true,
      failed: false
    });
    // Para assim que esgota - nao tenta o 3o item (so 2 chamadas de transacao, nao 3).
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("transacao estoura no meio do lote -> devolve o que ja foi retirado, failed=true, HTTP 200 (nao 500)", async () => {
    barcodeFindFirst.mockResolvedValueOnce({ id: "code-1", code: "7891234500001" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });
    // 1a transacao (item 1) commita normalmente via mockImplementation padrao.
    // 2a transacao (item 2) estoura de verdade - simula pooler/timeout.
    transaction.mockImplementationOnce(async (
      callback: (database: Record<string, unknown>) => Promise<unknown>
    ) => callback({ barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany } }));
    transaction.mockImplementationOnce(async () => {
      throw new Error("pooler timeout");
    });

    const response = await POST(request({ projectName: "Loja Externa", quantity: 3 }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      codes: ["7891234500001"],
      requested: 3,
      poolExhausted: true,
      failed: true
    });
    // Para no estouro - nao tenta o 3o item.
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("corrida: primeiro codigo ja foi pego por outro operador -> tenta o proximo dentro da mesma retirada", async () => {
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234500001" })
      .mockResolvedValueOnce({ id: "code-2", code: "7891234500002" });
    barcodeUpdateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    const response = await POST(request({ projectName: "Loja Externa", quantity: 1 }));
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, codes: ["7891234500002"], requested: 1, poolExhausted: false, failed: false });
    expect(barcodeFindFirst).toHaveBeenCalledTimes(2);
  });
});
