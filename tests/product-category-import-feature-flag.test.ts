import { describe, it, expect, vi } from "vitest";

const { projectFindUnique, productFindMany, productUpdate } = vi.hoisted(() => ({
  projectFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  productUpdate: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: projectFindUnique },
    productReview: { findMany: productFindMany, update: productUpdate }
  }
}));
vi.mock("@/lib/product-category-classifier", () => ({ classifyProductsWithAi: vi.fn() }));
vi.mock("@/lib/product-category-images", () => ({ syncCategoryReferenceSlots: vi.fn() }));
vi.mock("@/lib/feature-flags", () => ({ CATEGORY_REFERENCE_PHOTOS_ENABLED: false }));

import { classifyProductCategories } from "@/lib/product-category-import";

describe("classifyProductCategories com CATEGORY_REFERENCE_PHOTOS_ENABLED = false", () => {
  it("nao consulta projeto/produtos, nao classifica nada (no-op)", async () => {
    await classifyProductCategories("proj1", ["p1"]);
    expect(projectFindUnique).not.toHaveBeenCalled();
    expect(productFindMany).not.toHaveBeenCalled();
    expect(productUpdate).not.toHaveBeenCalled();
  });
});
