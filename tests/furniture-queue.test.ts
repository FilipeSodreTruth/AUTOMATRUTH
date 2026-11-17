import { beforeEach, describe, expect, it, vi } from "vitest";
const { findMany, imageFindMany, packed } = vi.hoisted(() => ({ findMany: vi.fn(), imageFindMany: vi.fn(), packed: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  $queryRaw: packed, productReview: { findMany }, productImage: { findMany: imageFindMany },
  reviewDecision: { findMany: vi.fn().mockResolvedValue([]) }, aiGeneration: { findMany: vi.fn().mockResolvedValue([]) }
} }));
import { getProductQueue, getQueueCounts, getProductWorklistData } from "@/lib/product-queue";
const slots = ["1-moveis-fundo-branco", "2-moveis-ambientada", "3-moveis-editorial", "4-moveis-especificacoes", "5-moveis-detalhes", "6-moveis-acabamento"];
const product = { id: "p", sku: "s", parentSku: null, relationType: "simple", cloneParentData: false, aiGenerations: [], status: "ai_approved", project: { imageSet: "moveis", owner: { clientAccountId: null } } };
beforeEach(() => { vi.clearAllMocks(); findMany.mockResolvedValue([product]); imageFindMany.mockResolvedValue([]); });
describe("fila no conjunto Móveis", () => {
  it("propaga Móveis e suas seis posições na consulta agrupada usada pela lista", async () => {
    const row = { ...product, decisions: [], candidates: [], images: slots.slice(0, 5).map(slot => ({ slot, status: "approved", publicUrl: `https://cdn/${slot}` })) };
    packed.mockResolvedValue([row]);
    const result = await getProductWorklistData("project", 8);
    expect(result.products[0].imageSet).toBe("moveis");
    expect(result.counts.photosToReview).toBe(1);
    expect(result.counts.readyToExport).toBe(0);
    const sql = packed.mock.calls[0][0].text;
    expect(sql).toContain('pr."imageSet"');
    expect(sql).toContain('owner."clientAccountId"');
    packed.mockResolvedValue([{ ...row, images: slots.map(slot => ({ slot, status: "approved", publicUrl: `https://cdn/${slot}` })) }]);
    expect((await getProductWorklistData("project", 8)).counts.readyToExport).toBe(1);
  });
  it("propaga o conjunto efetivo para o status da lista", async () => {
    const [row] = await getProductQueue("project");
    expect(row).toMatchObject({ imageSet: "moveis" });
    expect(findMany.mock.calls[0][0].select.project).toMatchObject({ select: { imageSet: true, owner: { select: { clientAccountId: true } } } });
  });
  it("cliente permanece no conjunto Padrão", async () => {
    findMany.mockResolvedValue([{ ...product, project: { imageSet: "moveis", owner: { clientAccountId: "account" } } }]);
    expect((await getProductQueue("project"))[0]).toMatchObject({ imageSet: "padrao" });
  });
  it("considera 5/6 revisão pendente e 6/6 concluído, ignorando conjunto anterior", async () => {
    const fotos = [...slots.slice(0, 5), "1-fundo-branco"].map((slot) => ({ productReviewId: "p", slot, status: "approved" }));
    imageFindMany.mockResolvedValue(fotos);
    expect((await getQueueCounts("project")).counts.photosToReview).toBe(1);
    imageFindMany.mockResolvedValue([...fotos, { productReviewId: "p", slot: slots[5], status: "approved" }]);
    expect((await getQueueCounts("project")).counts.photosToReview).toBe(0);
  });
});
