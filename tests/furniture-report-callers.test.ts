import { beforeEach, describe, expect, it, vi } from "vitest";
const { productFindMany, deletedCreateMany } = vi.hoisted(() => ({ productFindMany: vi.fn(), deletedCreateMany: vi.fn() }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  productReview: { findMany: productFindMany },
  $queryRaw: vi.fn().mockResolvedValue([{ id: "g" }]),
  deletedProductLog: { findMany: vi.fn().mockResolvedValue([]) },
  project: { findMany: vi.fn().mockResolvedValue([{ id: "project", name: "Móveis", owner: { email: "a@x.com" } }]) }
} }));
import { carregarSnapshot } from "@/lib/report-snapshot-db";
import { recordDeletedProducts } from "@/lib/deleted-product-log";
const slots = ["1-moveis-fundo-branco", "2-moveis-ambientada", "3-moveis-editorial", "4-moveis-especificacoes", "5-moveis-detalhes", "6-moveis-acabamento"];
const legacy = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"];
const now = new Date("2026-11-17T12:00:00Z");
function row(photoSlots: string[], clientAccountId: string | null = null) {
  return { id: "p", originalName: "Produto", sku: "P", projectId: "project", createdAt: now, updatedAt: now, ownImages: null,
    project: { name: "Móveis", imageSet: "moveis", owner: { clientAccountId } },
    images: photoSlots.map((slot) => ({ slot, status: "approved", updatedAt: now, approvedAt: now })),
    aiGenerations: [{ id: "g", status: "ai_approved", titleSeo: "Produto", descriptionHtml: "<p>Descrição</p>", approvedAt: now, approvedByEmail: "a@x.com", createdAt: now, updatedAt: now }]
  };
}
beforeEach(() => { vi.clearAllMocks(); deletedCreateMany.mockImplementation(({ data }) => Promise.resolve({ count: data.length })); });
describe("callers de relatório recebem o conjunto efetivo", () => {
  it("snapshot não fecha em 5/6 com fotos legadas e fecha em 6/6", async () => {
    productFindMany.mockResolvedValue([row([...slots.slice(0, 5), ...legacy])]);
    const partial = await carregarSnapshot();
    expect(partial.finalizados).toHaveLength(0);
    expect(partial.fotos).toHaveLength(5);
    expect(partial.eventosPorDia[0].fotosAprov).toBe(5);
    expect(productFindMany.mock.calls[0][0].select.project.select).toMatchObject({ imageSet: true, owner: { select: { clientAccountId: true } } });
    productFindMany.mockResolvedValue([row([...slots, ...legacy])]);
    const complete = await carregarSnapshot();
    expect(complete.finalizados).toHaveLength(1);
    expect(complete.fotos).toHaveLength(6);
  });
  it("snapshot protege cliente: quatro fotos padrão seguem fechando", async () => {
    productFindMany.mockResolvedValue([row([...slots, ...legacy], "client")]);
    const snapshot = await carregarSnapshot();
    expect(snapshot.finalizados).toHaveLength(1);
    expect(snapshot.fotos).toHaveLength(4);
  });
  it("ledger de exclusão registra 5/6 incompleto e 6/6 finalizado", async () => {
    const tx = { productReview: { findMany: productFindMany }, deletedProductLog: { createMany: deletedCreateMany } };
    productFindMany.mockResolvedValue([row([...slots.slice(0, 5), ...legacy])]);
    expect(await recordDeletedProducts(tx as never, ["p"], "a@x.com")).toBe(1);
    expect(deletedCreateMany.mock.calls[0][0].data[0].wasFinalized).toBe(false);
    productFindMany.mockResolvedValue([row(slots)]);
    await recordDeletedProducts(tx as never, ["p"], "a@x.com");
    expect(deletedCreateMany.mock.calls[1][0].data[0]).toMatchObject({ wasFinalized: true, creditedEmail: "a@x.com" });
  });
});
