import { describe, expect, it } from "vitest";
import { IMAGE_SETS, imageSetLabel, parseImageSet } from "@/lib/image-sets";

describe("parseImageSet", () => {
  it("aceita os conjuntos conhecidos", () => {
    expect(parseImageSet("padrao")).toBe("padrao");
    expect(parseImageSet("roupa")).toBe("roupa");
  });

  it("recusa qualquer outro valor", () => {
    expect(parseImageSet("moveis")).toBeNull();
    expect(parseImageSet("")).toBeNull();
    expect(parseImageSet(null)).toBeNull();
    expect(parseImageSet(7)).toBeNull();
  });
});

describe("imageSetLabel", () => {
  it("da o rotulo em pt-BR e cai em Padrao quando o valor e desconhecido", () => {
    expect(imageSetLabel("roupa")).toBe("Roupa");
    expect(imageSetLabel("padrao")).toBe("Padrão");
    expect(imageSetLabel("qualquer-coisa")).toBe("Padrão");
  });

  it("IMAGE_SETS lista os dois conjuntos, padrao primeiro", () => {
    expect(IMAGE_SETS.map((s) => s.id)).toEqual(["padrao", "roupa"]);
  });
});
