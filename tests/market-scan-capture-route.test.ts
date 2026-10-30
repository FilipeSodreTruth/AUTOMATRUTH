import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ find: vi.fn(), transaction: vi.fn(), fence: vi.fn(), upsert: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { sourcingItem: { findFirst: db.find, update: db.update }, sourcingComparable: { upsert: db.upsert }, $transaction: db.transaction } }));
vi.mock("@/lib/auth-token", () => ({ verifyToken: vi.fn(async () => ({ scope: "robot", projectId: "proj-1" })) }));
import { POST } from "@/app/api/opportunities/scan/[id]/capture/route";

function capture(patch: Record<string, unknown> = {}) {
  return POST(new Request("http://localhost/api/opportunities/scan/b1/capture?token=teste", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itemId: "p1", researchLeaseGeneration: 4, sourceUrl: "https://lista.mercadolivre.com.br/estojo", cards: [{ id: "MLB1", title: "Estojo", permalink: "https://produto.mercadolivre.com.br/MLB-1", price: 20 }], ...patch })
  }), { params: Promise.resolve({ id: "b1" }) });
}
beforeEach(() => {
  vi.clearAllMocks();
  db.find.mockResolvedValue({ id: "p1" });
  db.fence.mockResolvedValue({ count: 1 });
  db.upsert.mockResolvedValue({});
  db.update.mockResolvedValue({});
  db.transaction.mockImplementation(async (fn) => fn({ sourcingItem: { updateMany: db.fence, update: db.update }, sourcingComparable: { upsert: db.upsert } }));
});
describe("captura com controle da sessão da varredura", () => {
  it("grava os cards e finaliza dentro da mesma transação que valida a sessão", async () => {
    expect(await (await capture()).json()).toMatchObject({ ok: true, gravados: 1 });
    expect(db.fence).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "p1", researchStatus: "running", researchLeaseGeneration: 4 }) }));
    expect(db.upsert).toHaveBeenCalledOnce();
    expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ researchStatus: "done", researchLeaseStartedAt: null }) }));
    expect(db.transaction).toHaveBeenCalledOnce();
  });
  it("sessão antiga não sobrescreve o produto retomado ou concluído por outra sessão", async () => {
    db.fence.mockResolvedValue({ count: 0 });
    expect((await capture()).status).toBe(409);
    expect(db.upsert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });
  it("captura vazia antiga também não pode devolver um item concluído para a fila", async () => {
    db.fence.mockResolvedValue({ count: 0 });
    expect((await capture({ cards: [] })).status).toBe(409);
    expect(db.update).not.toHaveBeenCalled();
  });
  it("captura vazia da sessão atual permite nova tentativa", async () => {
    expect((await capture({ cards: [] })).status).toBe(422);
    expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ researchStatus: "retryable" }) }));
  });
  it("robô antigo sem identificador de sessão recebe instrução para atualizar", async () => {
    const response = await capture({ researchLeaseGeneration: undefined });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/atualize/i);
    expect(db.transaction).not.toHaveBeenCalled();
  });
});
