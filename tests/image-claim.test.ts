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
});
