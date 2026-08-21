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

describe("tecido", () => {
  it("descarta tecido diferente quando os dois declaram", () => {
    // Caso real: busca de vestido viscolycra trouxe "Vestido Tricoline Barrado"
    // a R$396 no meio de um mercado de R$62.
    expect(compararComNome("VESTIDO VISCOLYCRA COM BABADO", "Vestido Tricoline Barrado Limões Bear Momi"))
      .toMatchObject({ comparavel: false, motivo: "tecido_diferente" });
    expect(compararComNome("VESTIDO VISCOLYCRA", "Vestido Festa Luxo Midi Borboletas Tule Rosa"))
      .toMatchObject({ comparavel: false, motivo: "tecido_diferente" });
  });

  it("aceita o mesmo tecido e o silêncio", () => {
    expect(compararComNome("VESTIDO VISCOLYCRA", "Vestido Viscolycra Soltinho").comparavel).toBe(true);
    // Anuncio que nao declara tecido continua entrando: exigir declaracao
    // esvaziaria a amostra.
    expect(compararComNome("VESTIDO VISCOLYCRA", "Vestido Feminino Midi Soltinho").comparavel).toBe(true);
  });
});

describe("casos que passaram batido na primeira rodada", () => {
  it("pega kit com número colado (Kit2, Kt3, Combo2)", () => {
    // A tokenizacao quebra por nao-alfanumerico, entao "Kit2" vira UM token que
    // nao esta no set KIT - e "Kit2 Vestidos" entrava na faixa de um unitario.
    for (const titulo of ["Kit2 Vestidos Midi Viscolycra", "Kt3 Blusa Feminina", "Combo2 Camiseta"]) {
      expect(compararComNome("VESTIDO VISCOLYCRA", titulo).comparavel).toBe(false);
    }
  });

  it("produto que não declara grade é regular, então plus size fica fora", () => {
    // Plus size e SEMPRE declarado no titulo (e argumento de venda), entao silencio
    // no produto significa regular. Outro mercado, outro preco.
    expect(compararComNome("VESTIDO VISCOLYCRA COM BABADO", "Vestido Jubia Plus Size De Alcinha"))
      .toMatchObject({ comparavel: false, motivo: "grade_diferente" });
  });

  it("produto plus size aceita anúncio plus size", () => {
    expect(compararComNome("VESTIDO PLUS SIZE VISCOLYCRA", "Vestido Plus Size Midi Viscolycra").comparavel).toBe(true);
  });
});
