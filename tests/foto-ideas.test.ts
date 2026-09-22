import { describe, expect, it } from "vitest";
import { MAX_IDEIAS, ideaBriefText, parseFotoIdeas } from "../lib/foto-ideas";

const ideia = (over: Record<string, unknown> = {}) => ({
  titulo: "Macro no acabamento do cabo",
  o_que_mostra: "Close no cabo, ocupando o quadro todo",
  por_que: "Mostra o material real",
  tipo: "foto",
  foto_base: 2,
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

  it("sem enquadramento, o titulo sozinho ja e o pedido", () => {
    expect(ideaBriefText({ titulo: "Kit separado", oQueMostra: "" })).toBe("Kit separado");
  });
});
