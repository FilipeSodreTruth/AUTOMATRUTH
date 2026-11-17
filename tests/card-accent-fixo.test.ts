import { describe, expect, it } from "vitest";
import { pinCardAccent, pinProjectPhotoAccent } from "@/lib/card-accent-fixo";
import type { ArtDirection } from "@/lib/image-art-direction";

const SAO_MIGUEL = "cmt8zh3gu02k1i6r3582fqn1x";

const brief: ArtDirection = {
  cor_destaque: { hex: "#C21807", nome: "vermelho" },
  cor_secundaria: { hex: "#333333", nome: "grafite" },
  tema_mundo: "oficina"
};

describe("pinCardAccent", () => {
  it("troca a cor de destaque no projeto travado e preserva o resto do brief", () => {
    const pinned = pinCardAccent(brief, SAO_MIGUEL) as ArtDirection;

    expect(pinned.cor_destaque?.hex).toBe("#02327C");
    expect(pinned.cor_secundaria?.hex).toBe("#333333");
    expect(pinned.tema_mundo).toBe("oficina");
    // nao muta o brief original (as fotos 1/4 usam o mesmo objeto)
    expect(brief.cor_destaque?.hex).toBe("#C21807");
  });

  it("nao mexe em projeto sem cor travada nem em brief ausente", () => {
    expect(pinCardAccent(brief, "outro-projeto")).toBe(brief);
    expect(pinCardAccent(null, SAO_MIGUEL)).toBeNull();
  });
});

const SOS = "cmwko7s2m0p32hr8d313jmpnj";

describe("identidade SOS", () => {
  it("fixa amarelo em brief salvo e cards sem alterar o original", () => {
    const pinned = pinProjectPhotoAccent(brief, SOS) as ArtDirection;
    expect(pinned.cor_destaque?.hex).toBe("#FFF805");
    expect(pinned.dna_visual).toContain("#FFF805 predominante");
    expect(pinned.dna_visual).toContain("Preserve as cores reais do produto");
    expect(pinned.dna_visual).toContain("fundo branco");
    expect(pinned.tema_mundo).toBe("oficina");
    expect((pinCardAccent(pinned, SOS) as ArtDirection).cor_destaque?.hex).toBe("#FFF805");
    expect(brief.cor_destaque?.hex).toBe("#C21807");
  });
  it("mantem a regra mesmo sem brief e nao acumula instrucoes ao reutilizar cache", () => {
    const first = pinProjectPhotoAccent(null, SOS) as ArtDirection;
    expect(first.cor_destaque?.hex).toBe("#FFF805");
    expect(pinProjectPhotoAccent(first, SOS)).toEqual(first);
  });
  it("preserva outros projetos", () => {
    expect(pinProjectPhotoAccent(brief, SAO_MIGUEL)).toBe(brief);
    expect(pinProjectPhotoAccent(null, SAO_MIGUEL)).toBeNull();
  });
});
