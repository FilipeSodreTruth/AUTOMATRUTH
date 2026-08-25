import { describe, expect, it } from "vitest";
import { normalizeRelationType, validarRelacoes, type LinhaRelacao } from "@/lib/relation-type";

function linha(over: Partial<LinhaRelacao> = {}): LinhaRelacao {
  return { linha: 2, sku: "SKU1", tipo: "Produto Simples", parentSku: "", ...over };
}

describe("normalizeRelationType", () => {
  it("aceita o que o VariationBuilder escreve na planilha", () => {
    expect(normalizeRelationType("Produto Principal")).toBe("parent");
    expect(normalizeRelationType("Variação")).toBe("variation");
    expect(normalizeRelationType("Produto Simples")).toBe("simple");
  });

  it("aceita variantes digitadas na mao (sem acento, caixa alta, encurtado)", () => {
    expect(normalizeRelationType("VARIACAO")).toBe("variation");
    expect(normalizeRelationType(" simples ")).toBe("simple");
    expect(normalizeRelationType("Pai")).toBe("parent");
  });

  it("recusa os valores invalidos que existem hoje no banco", () => {
    // Categoria na coluna errada (um cliente preencheu assim a planilha toda).
    expect(normalizeRelationType("MOTOR")).toBeNull();
    expect(normalizeRelationType("FREIO")).toBeNull();
    // Sobra do default silencioso antigo.
    expect(normalizeRelationType("desconhecido")).toBeNull();
    // Acento corrompido por CSV latin-1 lido como UTF-8 (190 produtos).
    expect(normalizeRelationType("Varia��o")).toBeNull();
  });

  it("trata celula vazia como invalida, nunca como simples", () => {
    expect(normalizeRelationType("")).toBeNull();
    expect(normalizeRelationType("   ")).toBeNull();
    expect(normalizeRelationType(null)).toBeNull();
    expect(normalizeRelationType(undefined)).toBeNull();
  });
});

describe("validarRelacoes", () => {
  it("aceita planilha com pai + variacao e produto simples", () => {
    expect(
      validarRelacoes([
        linha({ linha: 2, sku: "PAI1", tipo: "Produto Principal" }),
        linha({ linha: 3, sku: "VAR1", tipo: "Variação", parentSku: "PAI1" }),
        linha({ linha: 4, sku: "AVULSO", tipo: "Produto Simples" })
      ])
    ).toEqual([]);
  });

  it("recusa pai sem nenhuma variacao na planilha", () => {
    const erros = validarRelacoes([linha({ linha: 7, sku: "PAI1", tipo: "Produto Principal" })]);
    expect(erros).toHaveLength(1);
    expect(erros[0]).toContain("nao tem nenhuma variacao");
    expect(erros[0]).toContain("7");
  });

  it("recusa pai cuja variacao aponta para outro SKU", () => {
    const erros = validarRelacoes([
      linha({ linha: 2, sku: "PAI1", tipo: "Produto Principal" }),
      linha({ linha: 3, sku: "VAR1", tipo: "Variação", parentSku: "OUTRO" })
    ]);
    expect(erros.join(" ")).toContain("nao tem nenhuma variacao");
  });

  it("separa erro de celula em branco de erro de valor invalido", () => {
    const erros = validarRelacoes([
      linha({ linha: 2, tipo: "" }),
      linha({ linha: 3, tipo: "MOTOR" })
    ]);
    expect(erros).toHaveLength(2);
    expect(erros[0]).toContain("em branco");
    expect(erros[1]).toContain('"MOTOR"');
  });

  it("resume a lista quando ha muitas linhas com problema", () => {
    const muitas = Array.from({ length: 14 }, (_, i) => linha({ linha: i + 2, tipo: "" }));
    const erros = validarRelacoes(muitas);
    expect(erros[0]).toContain("14 linha(s)");
    expect(erros[0]).toContain("e mais 4");
  });
});
