import { describe, it, expect } from "vitest";
import { buildCardModel } from "../lib/card-model";

const base = {
  cor_destaque: { hex: "#0ea5e9" },
  beneficios: ["Benefício A", "Benefício B", "Benefício C"],
};

describe("buildCardModel — specs (2)", () => {
  it("usa img2_specs.itens quando presente (com icone)", () => {
    const ad = { ...base, img2_specs: {
      headline: "Corta melhor", subheadline: "para o dia a dia",
      itens: [{ titulo: "Lâmina em aço", descricao: "afiação durável", icone: "scissors" }],
      beneficios_rodape: ["Resistente", "Fácil de usar"],
    }};
    const m = buildCardModel(ad, "2-especificacoes");
    expect(m).not.toBeNull();
    expect(m!.slot).toBe("2-especificacoes");
    // @ts-expect-error union
    expect(m!.items[0]).toEqual({ icon: "scissors", title: "Lâmina em aço", desc: "afiação durável" });
    expect(m!.palette.accent).toBe("#0ea5e9");
    expect(m!.footer).toEqual(["Resistente", "Fácil de usar"]);
    // acento preservado
    // @ts-expect-error union
    expect(m!.items[0].title).toContain("â");
  });

  it("sem itens: cai nos beneficios[] com icone padrão", () => {
    const m = buildCardModel({ ...base, img2_specs: {} }, "2-especificacoes");
    // @ts-expect-error union
    expect(m!.items.map((i) => i.title)).toEqual(["Benefício A", "Benefício B", "Benefício C"]);
    // @ts-expect-error union
    expect(m!.items[0].icon).toBe("circle-check");
  });
});

describe("buildCardModel — reviews (3)", () => {
  it("monta reviews de img3.cards", () => {
    const ad = { ...base, img3_avaliacoes: {
      headline: "Quem comprou recomenda",
      cards: [{ iniciais: "M.S.", texto: "Excelente produto" }],
      beneficios_rodape: ["Durável"],
    }};
    const m = buildCardModel(ad, "3-avaliacoes");
    // @ts-expect-error union
    expect(m!.reviews[0]).toEqual({ initials: "M.S.", text: "Excelente produto" });
  });

  it("sem cards de avaliação: retorna null (pula)", () => {
    expect(buildCardModel({ ...base, img3_avaliacoes: { cards: [] } }, "3-avaliacoes")).toBeNull();
    expect(buildCardModel({ ...base }, "3-avaliacoes")).toBeNull();
  });
});

// O modo composite desenha o rodape por CODIGO, sem passar pelo prompt - era o
// unico caminho sem filtro nenhum, entao "envio imediato" e "garantia de
// qualidade" chegavam na imagem por aqui. Mesmo filtro do prompt (filtrarRodape).
describe("buildCardModel - rodape filtrado igual ao prompt", () => {
  const specs = (rodape: string[]) =>
    buildCardModel(
      { img2_specs: { headline: "H", itens: [{ titulo: "t", descricao: "d" }], beneficios_rodape: rodape } } as never,
      "2-especificacoes"
    ) as { footer: string[] };

  it("tira promessa de logistica e de venda que a descricao nao sustenta", () => {
    const model = specs([
      "Envio imediato",
      "Garantia de qualidade",
      "Frete grátis",
      "Produto original",
      "Kit completo",
      "Fácil instalação"
    ]);
    expect(model.footer).toEqual(["Fácil instalação"]);
  });

  it("rodape legitimo passa inteiro", () => {
    expect(specs(["Antiaderente", "Fácil limpeza"]).footer).toEqual(["Antiaderente", "Fácil limpeza"]);
  });

  it("prova social usa o mesmo filtro", () => {
    const model = buildCardModel(
      {
        img3_avaliacoes: {
          headline: "H",
          cards: [{ iniciais: "M.S.", texto: "ótimo" }],
          beneficios_rodape: ["Entrega rápida", "Bom acabamento"]
        }
      } as never,
      "3-avaliacoes"
    ) as { footer: string[] };
    expect(model.footer).toEqual(["Bom acabamento"]);
  });
});
