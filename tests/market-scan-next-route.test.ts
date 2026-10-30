import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ batch: vi.fn(), find: vi.fn(), count: vi.fn(), claim: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { sourcingBatch: { findFirst: db.batch }, sourcingItem: { findFirst: db.find, count: db.count, updateMany: db.claim } } }));
vi.mock("@/lib/auth-token", () => ({ verifyToken: vi.fn(async () => ({ scope: "robot", projectId: "proj-1" })) }));
vi.mock("@/lib/opportunities/scan-category", () => ({ suggestMlCategory: vi.fn() }));
import { POST } from "@/app/api/opportunities/scan/[id]/next/route";

function next() {
  return POST(new Request("http://localhost/api/opportunities/scan/b1/next?token=teste", { method: "POST" }), { params: Promise.resolve({ id: "b1" }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.batch.mockResolvedValue({ id: "b1" });
  db.find.mockResolvedValue(null);
  db.count.mockResolvedValue(0);
  db.claim.mockResolvedValue({ count: 1 });
});

describe("fila da varredura após pausas", () => {
  it("não declara conclusão enquanto existe produto em outra sessão ou aguardando lease", async () => {
    db.count.mockResolvedValue(1);
    expect(await (await next()).json()).toMatchObject({ ok: true, done: false, retry: true, restantes: 1 });
  });
  it("permite retomar running abandonado e mantém o fence contra item já concluído", async () => {
    db.find.mockResolvedValue({ id: "p1", inputName: "Estojo escolar", categoryId: "MLB1", researchLeaseGeneration: 3 });
    db.count.mockResolvedValue(1);
    const body = await (await next()).json();
    expect(body.item.id).toBe("p1");
    expect(body.item.researchLeaseGeneration).toBe(4);
    const allowed = expect.objectContaining({ researchStatus: { in: expect.arrayContaining(["pending", "retryable", "running"]) }, OR: expect.arrayContaining([{ researchLeaseStartedAt: { lt: expect.any(Date) } }]) });
    expect(db.find).toHaveBeenCalledWith(expect.objectContaining({ where: allowed }));
    expect(db.claim).toHaveBeenCalledWith(expect.objectContaining({ where: allowed }));
    expect(db.count).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ researchStatus: { in: expect.arrayContaining(["running"]) } }) }));
  });
  it("fila vazia continua retornando done", async () => {
    expect(await (await next()).json()).toMatchObject({ ok: true, done: true, restantes: 0 });
  });
});
