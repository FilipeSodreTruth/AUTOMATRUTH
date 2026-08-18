import { describe, it, expect } from "vitest";
import { missingRequiredImages } from "@/lib/erp-export-shared";

const APPROVED_4 = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"].map((slot) => ({
  slot, status: "approved", publicUrl: "https://x/" + slot
}));
const APPROVED_6 = [...APPROVED_4, ...["5-referencia-1", "6-referencia-2"].map((slot) => ({
  slot, status: "approved", publicUrl: "https://x/" + slot
}))];

describe("missingRequiredImages", () => {
  it("projeto baseOnly: sempre null, mesmo sem foto nenhuma", () => {
    expect(missingRequiredImages(
      { images: [], category: null },
      { baseOnly: true, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("projeto antigo (requiresFullImageSet false): sempre null", () => {
    expect(missingRequiredImages(
      { images: [], category: null },
      { baseOnly: false, requiresFullImageSet: false }
    )).toBeNull();
  });

  it("sem categoria (tratado como precisa de fotos extra): exige as 6", () => {
    const missing = missingRequiredImages(
      { images: APPROVED_4 as never, category: null },
      { baseOnly: false, requiresFullImageSet: true }
    );
    expect(missing).toEqual(["5-referencia-1", "6-referencia-2"]);
  });

  it("categoria com needsExtraPhotos=true, com as 6 aprovadas: null", () => {
    expect(missingRequiredImages(
      { images: APPROVED_6 as never, category: { needsExtraPhotos: true } },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("categoria com needsExtraPhotos=false, so as 4 aprovadas: null (nao exige 5/6)", () => {
    expect(missingRequiredImages(
      { images: APPROVED_4 as never, category: { needsExtraPhotos: false } },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("categoria com needsExtraPhotos=false, faltando 1 das 4: lista o que falta", () => {
    const missing = missingRequiredImages(
      { images: APPROVED_4.slice(0, 3) as never, category: { needsExtraPhotos: false } },
      { baseOnly: false, requiresFullImageSet: true }
    );
    expect(missing).toEqual(["4-ambientada"]);
  });
});
