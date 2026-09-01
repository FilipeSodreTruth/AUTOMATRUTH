import { describe, expect, it } from "vitest";
import { imageSetFor } from "../scripts/image-prompt.mjs";
import { buildArtDirectionPrompt } from "../lib/image-art-direction";

// Regra do dono (2026-09-01): peso/medida de embalagem, NCM e codigo de barras
// nunca viram texto na imagem. Antes so o conjunto ROUPA tinha essa proibicao.
const PROIBICAO = /PROIBIDO usar como argumento de venda: peso/;

describe("REGRA_DADO_FICHA nos conjuntos de imagem", () => {
  for (const setId of ["padrao", "roupa"]) {
    it(`conjunto ${setId}: as artes com texto (2 e 3) carregam a proibicao`, () => {
      const set = imageSetFor(setId);
      const especificacoes = set.find((img) => img.key === "2-especificacoes");
      const avaliacoes = set.find((img) => img.key === "3-avaliacoes");
      expect(especificacoes.objective).toMatch(PROIBICAO);
      expect(avaliacoes.objective).toMatch(PROIBICAO);
    });
  }

  it("a regra nao proibe medida que e especificacao de uso", () => {
    const objetivo = imageSetFor("padrao").find((img) => img.key === "2-especificacoes").objective;
    expect(objetivo).toContain("capacidade 5 litros");
  });
});

describe("brief do diretor de arte", () => {
  it("a excecao fica colada na instrucao que manda preferir o dado da ficha", () => {
    const prompt = buildArtDirectionPrompt({ title: "Filtro X", desc: "Peso bruto 0,45 Kg", photoCount: 1 });
    const linhaDados = prompt.split("\n").find((l) => l.startsWith("- DADOS:"));
    expect(linhaDados).toBeDefined();
    expect(linhaDados).toContain("EXCECAO");
    expect(linhaDados).toMatch(/NCM, SKU, GTIN e codigo de barras NAO sao spec/);
  });
});

// Trava mecanica do brief: o prompt e instrucao, nao garantia. Age no brief
// porque ele alimenta os dois caminhos (prompt de imagem e compositor de card).
describe("stripDadoDeFicha", () => {
  const brief = () => ({
    beneficios: ["Apenas 0,12 kg de puro conforto", "Tecido respirável"],
    img2_specs: {
      itens: [
        { titulo: "Peso bruto", descricao: "0,45 Kg" },
        { titulo: "NCM 8421.23.00", descricao: "classificação" },
        { titulo: "Capacidade", descricao: "5 litros" },
        { titulo: "Rosca", descricao: "1/2 polegada" }
      ],
      beneficios_rodape: ["Leve: 120 g", "GTIN 7891234567895", "Fácil instalação"]
    },
    img3_avaliacoes: { beneficios_rodape: ["Dimensões 12 x 8 cm", "Bom acabamento"] }
  });

  it("tira peso, dimensao de embalagem, NCM e codigo de barras", async () => {
    const { stripDadoDeFicha } = await import("../lib/image-art-direction");
    const ad = brief();
    stripDadoDeFicha(ad);
    expect(ad.beneficios).toEqual(["Tecido respirável"]);
    expect(ad.img2_specs.beneficios_rodape).toEqual(["Fácil instalação"]);
    expect(ad.img3_avaliacoes.beneficios_rodape).toEqual(["Bom acabamento"]);
    expect(JSON.stringify(ad)).not.toContain("7891234567895");
    expect(JSON.stringify(ad)).not.toContain("8421");
  });

  it("mantem especificacao de USO, que o dono liberou", async () => {
    const { stripDadoDeFicha } = await import("../lib/image-art-direction");
    const ad = brief();
    stripDadoDeFicha(ad);
    expect(ad.img2_specs.itens).toEqual([
      { titulo: "Capacidade", descricao: "5 litros" },
      { titulo: "Rosca", descricao: "1/2 polegada" }
    ]);
  });

  it("brief sem os campos nao quebra", async () => {
    const { stripDadoDeFicha } = await import("../lib/image-art-direction");
    expect(() => stripDadoDeFicha({})).not.toThrow();
  });
});

// Achado do dono (2026-09-01): a foto 1 as vezes saia com fundo cinza. O
// objetivo do slot autorizava - dizia "fundo branco puro OU CINZA MUITO CLARO".
describe("foto 1: fundo branco sem alternativa", () => {
  for (const setId of ["padrao", "roupa"]) {
    it(`conjunto ${setId}: nao oferece cinza como opcao de fundo`, () => {
      const objetivo = imageSetFor(setId).find((img) => img.key === "1-fundo-branco").objective;
      expect(objetivo).toContain("BRANCO PURO");
      expect(objetivo).toMatch(/PROIBIDO cinza/);
      expect(objetivo).not.toMatch(/branco puro ou cinza/i);
    });
  }
});
