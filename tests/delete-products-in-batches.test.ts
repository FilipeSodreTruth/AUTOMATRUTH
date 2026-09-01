import { describe, expect, it } from "vitest";
import { deleteProductsInBatches } from "@/lib/deleted-product-log";

// Prisma falso: registra o tamanho de cada lote. O ledger (recordDeletedProducts)
// nunca lanca por contrato, entao aqui ele so passa pelo findMany/createMany.
function fakePrisma(falharNoLote?: number) {
  const lotes: number[] = [];
  const tx = {
    productReview: {
      findMany: async () => [],
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => ({ count: where.id.in.length })
    },
    deletedProductLog: { createMany: async () => ({ count: 0 }) },
    webhookLog: { deleteMany: async () => ({ count: 0 }) }
  };
  const prisma = {
    $transaction: async (fn: (t: typeof tx) => Promise<number>) => {
      lotes.push(0);
      if (falharNoLote === lotes.length) throw new Error("P2028 simulado");
      return fn(tx);
    }
  };
  return { prisma, lotes };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe("deleteProductsInBatches", () => {
  it("quebra em lotes de 50 em vez de uma transacao gigante", async () => {
    const { prisma, lotes } = fakePrisma();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await deleteProductsInBatches(prisma as any, ids(300), "proj", "eu@x.com");
    expect(lotes.length).toBe(6);
    expect(r).toEqual({ deleted: 300, error: null });
  });

  it("lote que falha para tudo e devolve quantos ja foram", async () => {
    const { prisma } = fakePrisma(3);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await deleteProductsInBatches(prisma as any, ids(300), "proj", "eu@x.com");
    expect(r.deleted).toBe(100);
    expect(r.error).toContain("P2028");
  });

  it("lista vazia nao abre transacao nenhuma", async () => {
    const { prisma, lotes } = fakePrisma();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await deleteProductsInBatches(prisma as any, [], "proj", null);
    expect(lotes.length).toBe(0);
    expect(r).toEqual({ deleted: 0, error: null });
  });
});
