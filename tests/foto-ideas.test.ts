import { describe, expect, it } from "vitest";
import { MAX_IDEIAS, buildFotoIdeasPrompt, fotosParaSugestao, ideaBriefText, parseFotoIdeas } from "../lib/foto-ideas";

const ideia = (over: Record<string, unknown> = {}) => ({
  titulo: "Macro no acabamento do cabo",
  o_que_mostra: "Close no cabo, ocupando o quadro todo",
  por_que: "Mostra o material real",
  tipo: "foto",
  foto_base: 2,
  evidencia: "o cabo aparece inteiro na diagonal, com o relevo nitido",
  ja_existe: false,
  ...over,
});

describe("parseFotoIdeas", () => {
  it("le a lista e normaliza os campos", () => {
    const ideias = parseFotoIdeas(JSON.stringify({ ideias: [ideia()] }), 3);
    expect(ideias).toEqual([
      {
        titulo: "Macro no acabamento do cabo",
        oQueMostra: "Close no cabo, ocupando o quadro todo",
        porQue: "Mostra o material real",
        tipo: "foto",
        fotoBase: 2,
        evidencia: "o cabo aparece inteiro na diagonal, com o relevo nitido",
        jaExiste: false,
      },
    ]);
  });

  // A TRAVA do recurso: ideia sem a foto que a sustenta e a que faria o gerador
  // desenhar uma face que ninguem fotografou.
  it("descarta ideia sem foto_base, com foto_base fora do intervalo ou sem titulo", () => {
    const payload = JSON.stringify({
      ideias: [
        ideia({ titulo: "Sem base", foto_base: undefined }),
        ideia({ titulo: "Foto que nao existe", foto_base: 9 }),
        ideia({ titulo: "Zero", foto_base: 0 }),
        ideia({ titulo: "" }),
        ideia({ titulo: "Boa" }),
      ],
    });
    expect(parseFotoIdeas(payload, 3).map((i) => i.titulo)).toEqual(["Boa"]);
  });

  // Evidencia e a prova de que a ideia saiu da foto, e nao do repertorio do nicho.
  it("descarta ideia sem evidencia do que a foto_base mostra", () => {
    const payload = JSON.stringify({ ideias: [ideia({ titulo: "Sem prova", evidencia: "  " }), ideia({ titulo: "Sem campo", evidencia: undefined }), ideia({ titulo: "Boa" })] });
    expect(parseFotoIdeas(payload, 3).map((i) => i.titulo)).toEqual(["Boa"]);
  });

  it("tipo so e 'arte' quando declarado; qualquer outra coisa vira 'foto'", () => {
    const payload = JSON.stringify({ ideias: [ideia({ tipo: "ARTE" }), ideia({ tipo: "infografico" }), ideia({ tipo: undefined })] });
    expect(parseFotoIdeas(payload, 3).map((i) => i.tipo)).toEqual(["arte", "foto", "foto"]);
  });

  it("corta em MAX_IDEIAS e aceita JSON embrulhado em markdown", () => {
    const lista = Array.from({ length: MAX_IDEIAS + 4 }, (_, n) => ideia({ titulo: `Ideia ${n}` }));
    const payload = "```json\n" + JSON.stringify({ ideias: lista }) + "\n```";
    expect(parseFotoIdeas(payload, 3)).toHaveLength(MAX_IDEIAS);
  });

  it("resposta sem a lista devolve vazio em vez de quebrar", () => {
    expect(parseFotoIdeas(JSON.stringify({ texto: "nao consegui" }), 3)).toEqual([]);
  });
});

describe("ideaBriefText", () => {
  it("junta titulo e enquadramento - e o texto que vai pro robo", () => {
    expect(ideaBriefText({ titulo: "Kit separado", oQueMostra: "As 6 peças lado a lado" })).toBe("Kit separado: As 6 peças lado a lado");
  });

  it("com evidencia, o robo recebe tambem o que aparece na foto de referencia", () => {
    expect(ideaBriefText({ titulo: "Macro no filete", oQueMostra: "Close na borda", evidencia: "a borda dourada aparece no canto direito" }))
      .toBe("Macro no filete: Close na borda. Na foto de referencia: a borda dourada aparece no canto direito");
  });

  it("sem enquadramento, o titulo sozinho ja e o pedido", () => {
    expect(ideaBriefText({ titulo: "Kit separado", oQueMostra: "" })).toBe("Kit separado");
  });
});

// O modelo so ve as fotos de REFERENCIA, nunca as 4 artes geradas - entao sem esta
// parte do prompt ele sugere o repertorio padrao, que e exatamente o que os 4 slots
// ja cobrem. Na primeira rodada em producao 4 de 7 sugestoes eram copia das 4.
describe("buildFotoIdeasPrompt", () => {
  it("proibe explicitamente as 4 imagens que todo produto ja tem", () => {
    const prompt = buildFotoIdeasPrompt({ title: "Jogo de copos", desc: "", photoCount: 3 });
    for (const slot of ["FUNDO BRANCO", "ESPECIFICACOES", "PROVA SOCIAL", "AMBIENTADA"]) {
      expect(prompt).toContain(slot);
    }
    expect(prompt).toContain("NENHUMA DELAS PODE VIRAR SUGESTAO");
  });
});

// A sugestao numera as fotos por esta lista e o aceite traduz o numero de volta
// pra URL por ela. Se o corte mudar de um lado so, a "foto 3" vira outra foto.
describe("fotosParaSugestao", () => {
  it("descarta o que nao e http e corta em 8, preservando a ordem", () => {
    const urls = ["", "data:image/png;base64,x", ...Array.from({ length: 10 }, (_, n) => `https://cdn/${n}.jpg`)];
    expect(fotosParaSugestao(urls)).toEqual(Array.from({ length: 8 }, (_, n) => `https://cdn/${n}.jpg`));
  });
});
