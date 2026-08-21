import { describe, expect, it } from "vitest";
import { compararComNome } from "@/lib/opportunities/scan-comparability";

const nome = "BABY LOOK VISCOLYCRA 10-12-14";

describe("compararComNome", () => {
  it("descarta kit quando o produto é peça avulsa", () => {
    // Caso real da primeira rodada: "Kit 6 Blusa Baby Look" a R$77,30 sao R$12,88
    // por peca. Entrar na faixa distorce o preco de mercado nos dois sentidos.
    for (const titulo of [
      "Kit 6 Blusa Baby Look Infantil De Viscolaycra",
      "Kit 2 Blusa Baby Look Infantil",
      "Combo 3 pecas Baby Look"
    ]) {
      expect(compararComNome(nome, titulo)).toMatchObject({ comparavel: false, motivo: "kit_vs_unidade" });
    }
  });

  it("descarta peça avulsa quando o produto é kit", () => {
    expect(compararComNome("KIT 3 BLUSA TERMICA", "Blusa Termica Feminina Manga Longa"))
      .toMatchObject({ comparavel: false, motivo: "unidade_vs_kit" });
  });

  it("descarta outro tipo de peça", () => {
    // "Jardineira Suspensorio Salopete" veio numa busca de vestido.
    expect(compararComNome("VESTIDO VISCOLYCRA COM PREGAS", "Jardineira Suspensório Salopete Midi Gode").comparavel)
      .toBe(false);
  });

  it("descarta produto usado", () => {
    expect(compararComNome(nome, "Blusa Baby Look Usada Seminova"))
      .toMatchObject({ comparavel: false, motivo: "usado" });
  });

  it("aceita quando não há conflito explícito", () => {
    expect(compararComNome(nome, "Blusa Baby Look Viscolycra Lisa").comparavel).toBe(true);
  });

  it("sinal ausente nunca exclui - sem perfil confirmado, rigor esvaziaria a amostra", () => {
    // O titulo nao diz publico nem grade; excluir por isso deixaria o produto
    // "sem dados", que e pior que uma faixa com algum ruido.
    expect(compararComNome("VESTIDO MANGA", "Vestido Soltinho Leve").comparavel).toBe(true);
  });
});
