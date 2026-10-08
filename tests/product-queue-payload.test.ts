import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findMany } } }));
import { getProductQueue } from "@/lib/product-queue";

beforeEach(() => findMany.mockReset());

describe("dados iniciais da lista de produtos", () => {
  it("não envia a descrição inteira para abrir uma lista que só precisa saber se há texto", async () => {
    findMany.mockResolvedValue([{ id: "p1", sku: "A", parentSku: null, relationType: "simple", cloneParentData: false,
      originalName: "Radiador", images: [], decisions: [], candidates: [],
      aiGenerations: [{ id: "ai1", titleSeo: null, descriptionHtml: "<p>" + "Texto extenso ".repeat(10000) + "</p>" }]
    }]);
    const rows = await getProductQueue("project");
    expect(rows[0]).toMatchObject({ id: "p1", hasAi: true });
    expect(Buffer.byteLength(JSON.stringify(rows))).toBeLessThan(1000);
  });

  it("mantém a ausência de texto quando a geração ainda está vazia", async () => {
    findMany.mockResolvedValue([{ id: "p1", sku: "A", parentSku: null, relationType: "simple", cloneParentData: false,
      images: [], decisions: [], candidates: [], aiGenerations: [{ titleSeo: null, descriptionHtml: null }]
    }]);
    expect((await getProductQueue("project"))[0]).toMatchObject({ hasAi: false });
  });

  it("consulta somente os alertas do candidato, sem carregar galeria e links de todos os produtos", async () => {
    findMany.mockResolvedValue([]);
    await getProductQueue("project");
    const select = findMany.mock.calls[0][0].select;
    for (const candidate of [select.candidates.select, select.decisions.select.candidate.select]) {
      expect(candidate.conflicts).toBe(true);
      expect(candidate.warnings).toBe(true);
      expect(candidate).not.toHaveProperty("pictures");
      expect(candidate).not.toHaveProperty("imageUrl");
      expect(candidate).not.toHaveProperty("permalink");
    }
  });
});
