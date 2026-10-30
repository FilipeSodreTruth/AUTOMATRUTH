import { describe, it, expect, vi, beforeEach } from "vitest";

const { imageUpsert, imageDeleteMany, productFindUnique } = vi.hoisted(() => ({
  imageUpsert: vi.fn(), imageDeleteMany: vi.fn(), productFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (fn: any) => fn({productImage:{upsert:imageUpsert,findUnique:async()=>null}}),
    productImage: { upsert: imageUpsert, deleteMany: imageDeleteMany },
    productReview: { findUnique: productFindUnique }
  }
}));

import { syncCategoryReferenceSlots, upsertReferenceSlot, upsertIdeaSlot, clearReferenceSlot } from "@/lib/product-category-images";

beforeEach(() => {
  vi.clearAllMocks();
  imageUpsert.mockResolvedValue({ id: "img1" });
  imageDeleteMany.mockResolvedValue({ count: 0 });
  // Padrao: projeto interno (sem conta cliente) - o caso cliente tem teste proprio.
  productFindUnique.mockResolvedValue({ project: { owner: { clientAccountId: null } } });
});

describe("syncCategoryReferenceSlots", () => {
  it("categoria com needsExtraPhotos e as 2 fotos: upsert dos slots 5/6 como queued (na fila do robo)", async () => {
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
        create: expect.objectContaining({ status: "queued", styleReferenceUrl: "https://cdn/1.jpg" }),
        update: expect.objectContaining({ status: "queued", styleReferenceUrl: "https://cdn/1.jpg" })
      })
    );
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productReviewId_slot: { productReviewId: "p1", slot: "6-referencia-2" } },
        create: expect.objectContaining({ status: "queued", styleReferenceUrl: "https://cdn/2.jpg" })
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

describe("upsertReferenceSlot", () => {
  it("upsert do slot com a url de estilo, status queued, label Referencia 1", async () => {
    await upsertReferenceSlot("p1", "5-referencia-1", "https://cdn/foto.jpg");
    expect(imageUpsert).toHaveBeenCalledWith({
      where: { productReviewId_slot: { productReviewId: "p1", slot: "5-referencia-1" } },
      create: { productReviewId: "p1", slot: "5-referencia-1", label: "Referência 1", status: "queued", styleReferenceUrl: "https://cdn/foto.jpg", ideaBrief: null, rejectionReason: null, error: null },
      update: { status: "queued", correctionHistory: null, generationId: null, styleReferenceUrl: "https://cdn/foto.jpg", ideaBrief: null, publicUrl: null, approvedByEmail: null, approvedAt: null, rejectionReason: null, error: null }
    });
  });

  it("slot 6-referencia-2: label Referencia 2", async () => {
    await upsertReferenceSlot("p1", "6-referencia-2", "https://cdn/foto2.jpg");
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ label: "Referência 2", styleReferenceUrl: "https://cdn/foto2.jpg" }) })
    );
  });
});

describe("clearReferenceSlot", () => {
  it("remove so o slot informado, nao o outro", async () => {
    await clearReferenceSlot("p1", "5-referencia-1");
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: "5-referencia-1" } });
  });
});

// Conta cliente nao roda robo local, e desde 2026-08-25 os slots 5/6 saem SO do
// robo - criar a linha deixaria a galeria em "Na fila" pra sempre.
describe("conta cliente nao tem slots 5/6", () => {
  it("upsertReferenceSlot nao cria nada", async () => {
    productFindUnique.mockResolvedValue({ project: { owner: { clientAccountId: "acc1" } } });
    await upsertReferenceSlot("p1", "5-referencia-1", "https://cdn/foto.jpg");
    expect(imageUpsert).not.toHaveBeenCalled();
  });

  it("syncCategoryReferenceSlots com categoria completa tambem nao cria nada", async () => {
    productFindUnique.mockResolvedValue({ project: { owner: { clientAccountId: "acc1" } } });
    await syncCategoryReferenceSlots("p1", {
      needsExtraPhotos: true,
      referencePhoto1Url: "https://cdn/1.jpg",
      referencePhoto2Url: "https://cdn/2.jpg"
    });
    expect(imageUpsert).not.toHaveBeenCalled();
  });
});

// As duas fontes do slot 5/6 sao mutuamente exclusivas por CONSTRUCAO: quem grava
// uma zera a outra no mesmo upsert. Se isso quebrar, o slot fica com foto de
// referencia E ideia ao mesmo tempo e a precedencia vira adivinhacao.
describe("fontes do slot 5/6 sao exclusivas", () => {
  it("aceitar uma ideia zera a foto de referencia do slot", async () => {
    await upsertIdeaSlot("p1", "5-referencia-1", JSON.stringify({ texto: "Macro no cabo", tipo: "foto", fotoBase: 2 }));
    const arg = imageUpsert.mock.calls[0][0];
    expect(arg.create.ideaBrief).toContain("Macro no cabo");
    expect(arg.create.styleReferenceUrl).toBeNull();
    expect(arg.update.styleReferenceUrl).toBeNull();
    expect(arg.create.status).toBe("queued");
  });

  it("definir uma foto de referencia zera a ideia do slot", async () => {
    await upsertReferenceSlot("p1", "5-referencia-1", "https://cdn/ref.jpg");
    const arg = imageUpsert.mock.calls[0][0];
    expect(arg.create.styleReferenceUrl).toBe("https://cdn/ref.jpg");
    expect(arg.create.ideaBrief).toBeNull();
    expect(arg.update.ideaBrief).toBeNull();
  });
});
