import { describe, it, expect } from "vitest";
import { missingRequiredImages } from "@/lib/erp-export-shared";

const APPROVED_4 = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"].map((slot) => ({
  slot, status: "approved", publicUrl: "https://x/" + slot
}));

describe("missingRequiredImages", () => {
  it("projeto baseOnly: sempre null, mesmo sem foto nenhuma", () => {
    expect(missingRequiredImages(
      { images: [], ownImages: null },
      { baseOnly: true, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("projeto antigo (requiresFullImageSet false): sempre null", () => {
    expect(missingRequiredImages(
      { images: [], ownImages: null },
      { baseOnly: false, requiresFullImageSet: false }
    )).toBeNull();
  });

  // O ponto da mudanca de 2026-08-25: as extras 5/6 viraram opcionais e NUNCA
  // seguram uma exportacao - nem quando nao existem, nem quando estao pendentes.
  it("so as 4 aprovadas: null - nao exige as extras 5/6", () => {
    expect(missingRequiredImages(
      { images: APPROVED_4 as never, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("5/6 existindo e NAO aprovadas nao entram na conta", () => {
    expect(missingRequiredImages(
      { images: [...APPROVED_4, { slot: "5-referencia-1", status: "queued", publicUrl: null }] as never, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("faltando 1 das 4: lista o que falta", () => {
    expect(missingRequiredImages(
      { images: APPROVED_4.slice(0, 3) as never, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    )).toEqual(["4-ambientada"]);
  });

  it("ownImages preenchido: satisfaz o gate sozinho, mesmo sem nenhuma ProductImage", () => {
    expect(missingRequiredImages(
      { images: [], ownImages: JSON.stringify(["https://cdn/own1.jpg"]) },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("ownImages vazio ([]): nao satisfaz - exige as 4, so as 4", () => {
    expect(missingRequiredImages(
      { images: [], ownImages: JSON.stringify([]) },
      { baseOnly: false, requiresFullImageSet: true }
    )).toEqual(["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]);
  });

  it("projeto novo exige 6 aprovadas e aceita as referencias para completar", () => {
    const project = { baseOnly: false, requiresFullImageSet: true, requiredPhotoCount: 6 };
    expect(missingRequiredImages(
      { images: APPROVED_4 as never, ownImages: null },
      project
    )).toEqual(["5-referencia-1", "6-referencia-2"]);
    expect(missingRequiredImages(
      { images: [...APPROVED_4,
        { slot: "5-referencia-1", status: "approved", publicUrl: "https://x/ref1" },
        { slot: "6-referencia-2", status: "approved", publicUrl: "https://x/ref2" }
      ] as never, ownImages: null },
      project
    )).toBeNull();
  });

  it("projeto novo exige seis fotos próprias quando usa ownImages", () => {
    expect(missingRequiredImages(
      { images: [], ownImages: JSON.stringify(["a", "b", "c", "d"]) },
      { baseOnly: false, requiresFullImageSet: true, requiredPhotoCount: 6 }
    )).toEqual(["foto própria", "foto própria"]);
    expect(missingRequiredImages(
      { images: [], ownImages: JSON.stringify(["a", "b", "c", "d", "e", "f"]) },
      { baseOnly: false, requiresFullImageSet: true, requiredPhotoCount: 6 }
    )).toBeNull();
  });
});
