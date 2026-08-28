import { describe, expect, it } from "vitest";
import { IMAGE_SETS, imageSetLabel, parseImageSet, slotsOf, enginesOf, imageSetOf } from "@/lib/image-sets";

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

describe("slotsOf", () => {
  it("conjunto padrao mantem a divisao de hoje: 1 e 4 no robo, 2 e 3 no pago", () => {
    expect(slotsOf("padrao")).toEqual([
      { key: "1-fundo-branco", engine: "robo" },
      { key: "2-especificacoes", engine: "pago" },
      { key: "3-avaliacoes", engine: "pago" },
      { key: "4-ambientada", engine: "robo" }
    ]);
  });

  it("conjunto roupa inverte prova social e cena de uso", () => {
    expect(slotsOf("roupa")).toEqual([
      { key: "1-fundo-branco", engine: "robo" },
      { key: "2-especificacoes", engine: "pago" },
      { key: "3-avaliacoes", engine: "robo" },
      { key: "4-ambientada", engine: "pago" }
    ]);
  });

  it("os dois conjuntos usam as MESMAS chaves - contagem e export nao mudam", () => {
    expect(slotsOf("roupa").map((s) => s.key)).toEqual(slotsOf("padrao").map((s) => s.key));
  });
});

describe("enginesOf", () => {
  it("separa por motor", () => {
    expect(enginesOf("roupa", "pago")).toEqual(["2-especificacoes", "4-ambientada"]);
    expect(enginesOf("roupa", "robo")).toEqual(["1-fundo-branco", "3-avaliacoes"]);
    expect(enginesOf("padrao", "pago")).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });
});

describe("imageSetOf", () => {
  it("le o conjunto do projeto interno", () => {
    expect(imageSetOf({ imageSet: "roupa", owner: { clientAccountId: null } })).toBe("roupa");
  });

  it("conta CLIENTE nunca recebe conjunto novo, mesmo com roupa gravado no banco", () => {
    expect(imageSetOf({ imageSet: "roupa", owner: { clientAccountId: "acc1" } })).toBe("padrao");
  });

  it("cai em padrao com projeto nulo, undefined ou com valor de conjunto invalido", () => {
    expect(imageSetOf(null)).toBe("padrao");
    expect(imageSetOf(undefined)).toBe("padrao");
    expect(imageSetOf({ imageSet: "moveis", owner: { clientAccountId: null } })).toBe("padrao");
    expect(imageSetOf({ imageSet: null, owner: { clientAccountId: null } })).toBe("padrao");
  });

  it("projeto de cliente com roupa gravado retorna padrao, nunca roupa", () => {
    expect(imageSetOf({ imageSet: "roupa", owner: { clientAccountId: "acc-cliente-1" } })).toBe("padrao");
    expect(imageSetOf({ imageSet: "roupa", owner: { clientAccountId: "acc-cliente-2" } })).toBe("padrao");
  });
});
