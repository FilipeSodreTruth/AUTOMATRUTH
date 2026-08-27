import { describe, expect, it } from "vitest";
import { pinCardAccent } from "@/lib/card-accent-fixo";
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
