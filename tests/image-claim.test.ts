import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted() garante que as fns ficam disponiveis ANTES que vi.mock() seja
// hoistado ao topo do arquivo pelo transform do vitest (comportamento do v2+).
const { findUnique, create, update, del } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  del: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { productImage: { findUnique, create, update, delete: del } },
}));

import { claimSlotDirect, releaseSlotDirect } from "@/lib/image-claim";

beforeEach(() => { findUnique.mockReset(); create.mockReset(); update.mockReset(); del.mockReset(); });

describe("claimSlotDirect", () => {
  it("sem linha: cria generating e reivindica", async () => {
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: "x" });
    expect(await claimSlotDirect("p", "2-especificacoes")).toEqual({ claimed: true });
  });

  it("ja gerada (pending_review): nao reivindica", async () => {
    findUnique.mockResolvedValue({ id: "x", status: "pending_review", updatedAt: new Date() });
    expect(await claimSlotDirect("p", "2-especificacoes")).toMatchObject({ claimed: false });
  });

  it("aprovada (approved): nao reivindica", async () => {
    findUnique.mockResolvedValue({ id: "x", status: "approved", updatedAt: new Date() });
    expect(await claimSlotDirect("p", "2-especificacoes")).toMatchObject({ claimed: false });
  });

  it("generating stale (>10min): re-reivindica e chama update", async () => {
    const staleDate = new Date(Date.now() - 11 * 60 * 1000);
    findUnique.mockResolvedValue({ id: "x", status: "generating", updatedAt: staleDate });
    update.mockResolvedValue({ id: "x" });
    const res = await claimSlotDirect("p", "2-especificacoes");
    expect(res).toEqual({ claimed: true });
    expect(update).toHaveBeenCalledWith({ where: { id: "x" }, data: { status: "generating" } });
  });

  it("rejeitada (rejected): re-reivindica e chama update", async () => {
    findUnique.mockResolvedValue({ id: "x", status: "rejected", updatedAt: new Date() });
    update.mockResolvedValue({ id: "x" });
    const res = await claimSlotDirect("p", "2-especificacoes");
    expect(res).toEqual({ claimed: true });
    expect(update).toHaveBeenCalledWith({ where: { id: "x" }, data: { status: "generating" } });
  });

  it("perde a corrida (P2002): nao reivindica", async () => {
    findUnique.mockResolvedValue(null);
    create.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    expect(await claimSlotDirect("p", "2-especificacoes")).toMatchObject({ claimed: false });
  });
});

describe("releaseSlotDirect", () => {
  it("apaga so se ainda generating", async () => {
    findUnique.mockResolvedValue({ id: "x", status: "generating" });
    await releaseSlotDirect("p", "2-especificacoes");
    expect(del).toHaveBeenCalledWith({ where: { id: "x" } });
  });

  it("NAO apaga se status nao e generating (ex: pending_review)", async () => {
    findUnique.mockResolvedValue({ id: "x", status: "pending_review" });
    await releaseSlotDirect("p", "2-especificacoes");
    expect(del).not.toHaveBeenCalled();
  });
});
