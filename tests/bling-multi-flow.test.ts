import { decidePrices, proposalsFor } from "@/lib/portal-price-decisions";
import { expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { deriveMarketplaceApprovalSnapshot } from "@/lib/marketplace-pricing";
import { multiAction } from "@/lib/bling-multi-service";

const transport = vi.hoisted(() => ({ inspect: vi.fn(), applyChanges: vi.fn() }));
vi.mock("@/lib/bling-multi", () => ({ ...transport, LinkError: class extends Error {} }));
const local = /^postgresql:\/\/mock@localhost:56379\/precomulti\?host=\/tmp\/precomulti\.\w+$/.test(process.env.DATABASE_URL ?? "");

it.runIf(local)("exige aprovação vigente, prévia do próprio operador e confirmação única por canal", async () => {
  const { id: user } = await prisma.user.create({ data: { email: crypto.randomUUID() + "@example.invalid", passwordHash: "disabled" } });
  const { id: projectId } = await prisma.project.create({ data: { name: "Loja teste", ownerId: user } });
  const { id: productId } = await prisma.productReview.create({
    data: { projectId, rowId: "1", originalName: "Garrafa", sku: "A", cost: 45 }
  });
  const market = "shopee";
  await prisma.projectMarketplaceConfig.create({ data: { projectId, marketplace: market, blingStoreId: "5" } });
  const preview = { action: "preview", productId, market };
  const call = (body: object) => multiAction(projectId, user, body);
  await expect(call(preview)).rejects.toThrow(/desabilitad/);
  vi.stubEnv("BLING_MULTI_READ_PROJECT", projectId);
  await expect(call(preview)).rejects.toThrow(/aprov/i);
  expect(transport.inspect).not.toHaveBeenCalled();
  const run = await prisma.pricingRun.create({ data: { projectId, marketplace: market, userId: user, sellerType: "cnpj", status: "completed" } });
  const result = await prisma.pricingProductResult.create({
    data: { productReviewId: productId, productName: "Garrafa", pricingRunId: run.id, sku: "A", cost: 45, suggestedPrice: 96.93 }
  });
  const input = { pricingProductResultId: result.id, pricingListingScenarioId: null, approvedPriceCents: 9693 };
  const approval = await deriveMarketplaceApprovalSnapshot(input);
  await prisma.marketplacePriceApproval.create({ data: {
    ...input, projectId, productReviewId: productId, marketplace: market, inputHash: approval.inputHash,
    policyVersion: approval.policyVersion, calculationSnapshot: JSON.stringify(approval), approvedById: user
  } });
  const item = { product: 55, id: "1", before: 10000, after: 9693, sku: "A", code: "SKU-1", state: "Multiloja", variants: [] };
  transport.inspect.mockResolvedValue([item]);
  const prepare = async () => {
    const data = await call(preview);
    if (!("planId" in data) || !data.planId) throw Error("Sem prévia");
    return { action: "send", planId: data.planId };
  };
  const send = await prepare();
  expect(transport.inspect).toHaveBeenCalledWith(expect.objectContaining({ store: 5, market }), 9693);
  await expect(call(send)).rejects.toThrow(/desabilitad/);
  vi.stubEnv("BLING_MULTI_WRITE_PROJECT", projectId);
  await expect(multiAction(projectId, "outro", send)).rejects.toThrow();
  await expect(call({ ...send, price: 1 })).rejects.toThrow();
  await prisma.blingPricePlan.update({ where: { id: send.planId }, data: { expiresAt: new Date(0) } });
  await expect(call(send)).rejects.toThrow(/expirad/);
  const ml = await prepare();
  await prisma.blingPricePlan.update({ where: { id: ml.planId }, data: { marketplace: "mercado_livre" } });
  await expect(call(ml)).rejects.toThrow(/sincronização/);
  const changed = await prepare();
  transport.inspect.mockResolvedValueOnce([{ ...item, before: 9900 }]);
  await expect(call(changed)).rejects.toThrow(/mud/i);
  expect(transport.applyChanges).not.toHaveBeenCalled();
  const beforeRequest = await prepare();
  const portal = await prisma.projectPortal.create({ data: {
    projectId, passwordHash: "disabled", pricingFields: ["price", "price_review"]
  } });
  const [proposal] = await proposalsFor(prisma, projectId, productId);
  expect(await decidePrices(portal.key, { scope: "portal", sub: portal.revision, projectId, exp: 2e9 },
    { productId, decision: "changes", comment: "Rever frete", proposals: [{ market, version: proposal.version }] })).toBe(200);
  await expect(call(beforeRequest)).rejects.toThrow(/cliente pediu ajuste/i);
  await expect(call(preview)).rejects.toThrow(/cliente pediu ajuste/i);
  expect(transport.applyChanges).not.toHaveBeenCalled();
  await prisma.marketplacePriceApproval.update({ where: { id: proposal.id }, data: { approvedAt: new Date() } });
  const confirmed = await prepare();
  const both = await Promise.allSettled([call(confirmed), call(confirmed)]);
  expect(both.filter(r => r.status === "fulfilled")).toHaveLength(1);
  expect(transport.applyChanges).toHaveBeenCalledTimes(1);
  await expect(call(confirmed)).rejects.toThrow();
  const earlier = await prepare();
  const lost = await prepare();
  transport.applyChanges.mockImplementationOnce(async (_, __, guard) => {
    await guard();
    throw new Error("timeout");
  });
  await expect(call(lost)).rejects.toThrow(/confira/i);
  await expect(call(preview)).rejects.toThrow(/confira/i);
  expect(transport.applyChanges).toHaveBeenCalledTimes(2);
  const review = { action: "review", planId: lost.planId };
  const resolve = { action: "resolve", planId: lost.planId, prices: [9693], checked: true };
  await expect(call(preview)).rejects.toMatchObject({ recoveryId: lost.planId });
  await expect(multiAction(projectId, "outro", review)).rejects.toThrow(/operador/);
  transport.inspect.mockResolvedValueOnce([{ ...item, id: "2" }]);
  await expect(call(review)).rejects.toThrow(/vínculo/i);
  await expect(call(review)).resolves.toMatchObject({ review: { prices: [10000] } });
  await expect(call(resolve)).rejects.toThrow(/mudaram/);
  await expect(call({ ...resolve, checked: false })).rejects.toThrow(/inválida/);
  vi.stubEnv("BLING_MULTI_WRITE_PROJECT", "");
  await expect(call(resolve)).rejects.toThrow(/desabilitad/);
  vi.stubEnv("BLING_MULTI_WRITE_PROJECT", projectId);
  transport.inspect.mockResolvedValue([{ ...item, before: 9693 }]);
  const results = await Promise.allSettled([call(resolve), call(resolve)]);
  expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
  const closed = await prisma.blingPricePlan.findUniqueOrThrow({ where: { id: lost.planId } });
  expect(closed.status).toBe("reconciled");
  expect(JSON.parse(closed.snapshot).reconciliation).toMatchObject({ actorId: user, prices: [9693], outcome: "confirmed" });
  await expect(call(earlier)).rejects.toThrow(/expirada/);
  await expect(call(preview)).resolves.toMatchObject({ planId: null });

  transport.inspect.mockResolvedValue([item]);
  const stalled = await prepare();
  const where = { id: stalled.planId };
  await prisma.blingPricePlan.update({ where, data: { status: "processing" } });
  await expect(call({ ...review, planId: stalled.planId })).rejects.toThrow(/andamento/);
  await prisma.blingPricePlan.update({ where, data: { updatedAt: new Date(0) } });
  await expect(multiAction(projectId, "admin", { ...resolve, planId: stalled.planId, prices: [10000] }, true))
    .resolves.toEqual({ resolved: true, outcome: "divergent" });
  expect(transport.applyChanges).toHaveBeenCalledTimes(2);
  await expect(prepare()).resolves.toHaveProperty("planId");
  vi.unstubAllEnvs();
}, 15000);
