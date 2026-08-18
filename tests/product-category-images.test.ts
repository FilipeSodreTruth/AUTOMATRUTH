import { describe, it, expect, vi, beforeEach } from "vitest";

const { imageUpsert, imageDeleteMany } = vi.hoisted(() => ({ imageUpsert: vi.fn(), imageDeleteMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { productImage: { upsert: imageUpsert, deleteMany: imageDeleteMany } }
}));

import { syncCategoryReferenceSlots } from "@/lib/product-category-images";

beforeEach(() => {
  vi.clearAllMocks();
  imageUpsert.mockResolvedValue({ id: "img1" });
  imageDeleteMany.mockResolvedValue({ count: 0 });
});

describe("syncCategoryReferenceSlots", () => {
  it("categoria com needsExtraPhotos e as 2 fotos: upsert dos slots 5/6 como generating", async () => {
    await syncCategoryReferenceSlots("p1", {
      needsExtraPhotos: true,
      referencePhoto1Url: "https://cdn/1.jpg",
      referencePhoto2Url: "https://cdn/2.jpg"
    });
    expect(imageUpsert).toHaveBeenCalledTimes(2);
    expect(imageDeleteMany).not.toHaveBeenCalled();
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productReviewId_slot: { productReviewId: "p1", slot: "5-referencia-1" } },
        create: expect.objectContaining({ status: "generating", styleReferenceUrl: "https://cdn/1.jpg" }),
        update: expect.objectContaining({ status: "generating", styleReferenceUrl: "https://cdn/1.jpg" })
      })
    );
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productReviewId_slot: { productReviewId: "p1", slot: "6-referencia-2" } },
        create: expect.objectContaining({ status: "generating", styleReferenceUrl: "https://cdn/2.jpg" })
      })
    );
  });

  it("category null: remove os slots 5/6 existentes", async () => {
    await syncCategoryReferenceSlots("p1", null);
    expect(imageUpsert).not.toHaveBeenCalled();
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: { in: ["5-referencia-1", "6-referencia-2"] } } });
  });

  it("categoria com needsExtraPhotos=false: remove os slots, mesmo com as 2 fotos setadas", async () => {
    await syncCategoryReferenceSlots("p1", {
      needsExtraPhotos: false,
      referencePhoto1Url: "https://cdn/1.jpg",
      referencePhoto2Url: "https://cdn/2.jpg"
    });
    expect(imageUpsert).not.toHaveBeenCalled();
    expect(imageDeleteMany).toHaveBeenCalledTimes(1);
  });

  it("categoria needsExtraPhotos=true mas faltando 1 das 2 fotos: remove os slots (nunca upsert parcial)", async () => {
    await syncCategoryReferenceSlots("p1", {
      needsExtraPhotos: true,
      referencePhoto1Url: "https://cdn/1.jpg",
      referencePhoto2Url: null
    });
    expect(imageUpsert).not.toHaveBeenCalled();
    expect(imageDeleteMany).toHaveBeenCalledTimes(1);
  });
});
