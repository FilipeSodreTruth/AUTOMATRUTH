import { describe, it, expect, vi, beforeEach } from "vitest";

const { projectFindUnique, productFindMany, productUpdate, categoryFindMany, categoryUpsert, classifyMock, syncMock } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  productUpdate: vi.fn(),
  categoryFindMany: vi.fn(),
  categoryUpsert: vi.fn(),
  classifyMock: vi.fn(),
  syncMock: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productReview: { findMany: productFindMany, update: productUpdate },
    productCategory: { findMany: categoryFindMany, upsert: categoryUpsert }
  }
}));
vi.mock("@/lib/product-category-classifier", () => ({ classifyProductsWithAi: classifyMock }));
vi.mock("@/lib/product-category-images", () => ({ syncCategoryReferenceSlots: syncMock }));

import { classifyProductCategories } from "@/lib/product-category-import";

beforeEach(() => {
  vi.clearAllMocks();
  projectFindUnique.mockResolvedValue({ baseOnly: false });
  categoryFindMany.mockResolvedValue([]);
  categoryUpsert.mockResolvedValue({ id: "cat1" });
});

describe("classifyProductCategories", () => {
  it("projeto baseOnly: nao chama a IA nem toca em produto", async () => {
    projectFindUnique.mockResolvedValue({ baseOnly: true });
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "X", brand: null, productType: null }]);
    await classifyProductCategories("proj1", ["p1"]);
    expect(classifyMock).not.toHaveBeenCalled();
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("classifica e grava categoryId em cada produto", async () => {
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "Luminaria", brand: null, productType: null }]);
    classifyMock.mockResolvedValue([{ productId: "p1", categoryName: "Iluminacao" }]);
    await classifyProductCategories("proj1", ["p1"]);
    expect(categoryUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId_name: { projectId: "proj1", name: "Iluminacao" } }
      })
    );
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { categoryId: "cat1" } });
  });

  it("depois de gravar categoryId, sincroniza os slots 5/6 com a categoria classificada", async () => {
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "Luminaria", brand: null, productType: null }]);
    classifyMock.mockResolvedValue([{ productId: "p1", categoryName: "Iluminacao" }]);
    const category = { id: "cat1", needsExtraPhotos: true, referencePhoto1Url: "https://cdn/1.jpg", referencePhoto2Url: "https://cdn/2.jpg" };
    categoryUpsert.mockResolvedValue(category);
    await classifyProductCategories("proj1", ["p1"]);
    expect(syncMock).toHaveBeenCalledWith("p1", category);
  });

  it("falha da IA no lote: nenhum produto do lote e tocado (fica sem categoria)", async () => {
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "X", brand: null, productType: null }]);
    classifyMock.mockRejectedValue(new Error("timeout"));
    await expect(classifyProductCategories("proj1", ["p1"])).resolves.toBeUndefined();
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("falha ao ler o projeto (ex.: soluco transitorio do banco): nao lanca, so nao classifica", async () => {
    projectFindUnique.mockRejectedValue(new Error("ECONNRESET"));
    productFindMany.mockResolvedValue([{ id: "p1", originalName: "X", brand: null, productType: null }]);
    await expect(classifyProductCategories("proj1", ["p1"])).resolves.toBeUndefined();
    expect(classifyMock).not.toHaveBeenCalled();
  });

  it("sem productIds, nao consulta nada", async () => {
    await classifyProductCategories("proj1", []);
    expect(productFindMany).not.toHaveBeenCalled();
  });

  it("mais de 30 produtos: divide em lotes", async () => {
    const many = Array.from({ length: 35 }, (_, i) => ({ id: `p${i}`, originalName: `N${i}`, brand: null, productType: null }));
    productFindMany.mockResolvedValue(many);
    classifyMock.mockResolvedValue([]);
    await classifyProductCategories("proj1", many.map((p) => p.id));
    expect(classifyMock).toHaveBeenCalledTimes(2);
    expect(classifyMock.mock.calls[0][0]).toHaveLength(30);
    expect(classifyMock.mock.calls[1][0]).toHaveLength(5);
  });
});
