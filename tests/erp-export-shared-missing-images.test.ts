import { describe, it, expect, vi } from "vitest";
// Feature em standby (ver lib/feature-flags.ts) - liga a flag pra continuar
// testando a logica real do gate; o caso "flag desligada" tem arquivo proprio.
vi.mock("@/lib/feature-flags", () => ({ CATEGORY_REFERENCE_PHOTOS_ENABLED: true }));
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
      { images: [], category: null, ownImages: null },
      { baseOnly: true, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("projeto antigo (requiresFullImageSet false): sempre null", () => {
    expect(missingRequiredImages(
      { images: [], category: null, ownImages: null },
      { baseOnly: false, requiresFullImageSet: false }
    )).toBeNull();
  });

  it("sem categoria (tratado como precisa de fotos extra): exige as 6", () => {
    const missing = missingRequiredImages(
      { images: APPROVED_4 as never, category: null, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    );
    expect(missing).toEqual(["5-referencia-1", "6-referencia-2"]);
  });

  it("categoria com needsExtraPhotos=true, com as 6 aprovadas: null", () => {
    expect(missingRequiredImages(
      { images: APPROVED_6 as never, category: { needsExtraPhotos: true }, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("categoria com needsExtraPhotos=false, so as 4 aprovadas: null (nao exige 5/6)", () => {
    expect(missingRequiredImages(
      { images: APPROVED_4 as never, category: { needsExtraPhotos: false }, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("categoria com needsExtraPhotos=false, faltando 1 das 4: lista o que falta", () => {
    const missing = missingRequiredImages(
      { images: APPROVED_4.slice(0, 3) as never, category: { needsExtraPhotos: false }, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    );
    expect(missing).toEqual(["4-ambientada"]);
  });

  it("ownImages preenchido: satisfaz o gate sozinho, mesmo sem nenhuma ProductImage", () => {
    expect(missingRequiredImages(
      { images: [], category: null, ownImages: JSON.stringify(["https://cdn/own1.jpg"]) },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("ownImages preenchido: satisfaz mesmo para categoria que precisa de fotos extra (5/6)", () => {
    expect(missingRequiredImages(
      { images: [], category: { needsExtraPhotos: true }, ownImages: JSON.stringify(["https://cdn/own1.jpg"]) },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("ownImages vazio ([]): nao satisfaz - continua exigindo as fotos normais", () => {
    const missing = missingRequiredImages(
      { images: [], category: null, ownImages: JSON.stringify([]) },
      { baseOnly: false, requiresFullImageSet: true }
    );
    expect(missing).toEqual(["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada", "5-referencia-1", "6-referencia-2"]);
  });

  it("ownImages null/invalido: nao satisfaz - segue o gate normal", () => {
    const missing = missingRequiredImages(
      { images: APPROVED_4 as never, category: { needsExtraPhotos: false }, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    );
    expect(missing).toBeNull();
  });
});
