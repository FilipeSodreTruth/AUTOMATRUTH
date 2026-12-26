import { beforeEach, expect, it, vi } from "vitest";
import { reviewInterruptedPlan } from "@/lib/bling-price-recovery";

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), updateMany: vi.fn(), inspect: vi.fn() }));
vi.mock("@/lib/bling-multi", () => ({ inspect: mocks.inspect, LinkError: class extends Error {} }));
vi.mock("@/lib/prisma", () => {
  const db = { blingPricePlan: { findFirst: mocks.findFirst, updateMany: mocks.updateMany } };
  return { prisma: { ...db, $transaction: (fn: (db: unknown) => unknown) => fn(db) } };
});

const changes = ["A", "B"].map((sku, i) => ({
  sku, product: i + 1, code: sku, id: String(i + 3), state: "Multiloja", variants: [], before: 8000, after: 9000
}));
const dest = { project: "p", market: "shopee", store: 4, members: changes.map(c => ({ sku: c.sku, id: String(c.product) })) };
const plan = { id: "x", productId: "pai", marketplace: dest.market, status: "uncertain",
  updatedAt: new Date(0), snapshot: JSON.stringify({ dest, changes, approvalId: "original" }) };
const resolve = () => reviewInterruptedPlan("p", "operator", {
  action: "resolve", planId: plan.id, checked: true, prices: [9000, 8000]
}, false);

beforeEach(() => {
  mocks.findFirst.mockReset().mockResolvedValue(plan);
  mocks.updateMany.mockReset().mockResolvedValue({ count: 1 });
  mocks.inspect.mockReset().mockResolvedValue([{ ...changes[0], before: 9000 }, changes[1]]);
});

it("confere um envio parcial e registra a diferença sem repetir o envio", async () => {
  await expect(reviewInterruptedPlan("p", "operator", { action: "review", planId: plan.id }, false))
    .resolves.toMatchObject({ review: { prices: [9000, 8000], changes } });
  expect(mocks.updateMany).not.toHaveBeenCalled();
  await expect(resolve()).resolves.toEqual({ resolved: true, outcome: "divergent" });
  expect(mocks.inspect).toHaveBeenCalledTimes(2);
  expect(JSON.parse(mocks.updateMany.mock.calls[0][0].data.snapshot)).toMatchObject({
    approvalId: "original", changes, reconciliation: { actorId: "operator", outcome: "divergent", prices: [9000, 8000] }
  });
  expect(mocks.updateMany.mock.calls[1][0].where).toEqual({
    projectId: "p", productId: "pai", marketplace: "shopee", status: "preview"
  });
});

it("exige outra consulta se o preço mudar e mantém o bloqueio se um SKU desaparecer", async () => {
  mocks.inspect.mockResolvedValueOnce(changes).mockResolvedValueOnce([changes[0]]);
  await expect(resolve()).rejects.toThrow(/mudaram/);
  await expect(resolve()).rejects.toThrow(/Vínculo/);
  expect(mocks.updateMany).not.toHaveBeenCalled();
});

it("um envio ativo não pode ser encerrado e outro operador não pode sobrescrever a conferência", async () => {
  mocks.findFirst.mockResolvedValueOnce({ ...plan, status: "processing", updatedAt: new Date() });
  await expect(resolve()).rejects.toThrow(/andamento/);
  expect(mocks.inspect).not.toHaveBeenCalled();
  mocks.updateMany.mockResolvedValueOnce({ count: 0 });
  await expect(resolve()).rejects.toThrow(/já foi conferido/);
  expect(mocks.updateMany).toHaveBeenCalledTimes(1);
});
