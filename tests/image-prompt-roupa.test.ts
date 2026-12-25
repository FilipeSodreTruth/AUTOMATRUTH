import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo); tipos em image-prompt.d.ts
import { IMAGE_SET, imageSetFor, buildPrompt, POSE_APOIADA } from "../scripts/image-prompt.mjs";

describe("regra de dado das artes de roupa", () => {
  // Achado do dono na primeira geracao real (2026-08-28): a arte de callouts
  // trouxe "Apenas 0,12 kg de puro conforto", pegando o peso liquido da ficha.
  // Peso e dimensao estao la por causa de frete, nao sao beneficio.
  it("as tres artes de conteudo proibem peso, dimensao e dado fiscal", () => {
    const roupa = imageSetFor("roupa") as Array<{ key: string; objective: string }>;
    for (const key of ["2-especificacoes", "3-avaliacoes", "4-ambientada"]) {
      const objetivo = roupa.find((i) => i.key === key)!.objective;
      expect(objetivo).toMatch(/PROIBIDO usar como argumento de venda/);
      expect(objetivo).toMatch(/peso \(liquido ou bruto\)/);
      expect(objetivo).toMatch(/NCM/);
    }
  });

  it("faixa de tamanho continua liberada - veio das variacoes, e dado real", () => {
    const roupa = imageSetFor("roupa") as Array<{ key: string; objective: string }>;
    const objetivo = roupa.find((i) => i.key === "2-especificacoes")!.objective;
    expect(objetivo).toMatch(/faixa de tamanho continuam liberados/);
  });
});

describe("imageSetFor", () => {
  it("padrao devolve o conjunto historico", () => {
    expect(imageSetFor("padrao")).toBe(IMAGE_SET);
  });

  it("roupa usa as mesmas 4 chaves, na mesma ordem", () => {
    expect(imageSetFor("roupa").map((i: { key: string }) => i.key)).toEqual(
      IMAGE_SET.map((i: { key: string }) => i.key)
    );
  });

  it("roupa troca o objetivo das artes de conteudo", () => {
    const roupa = imageSetFor("roupa");
    const padrao = imageSetFor("padrao");
    const chave = (set: Array<{ key: string; objective: string }>, k: string) =>
      set.find((i) => i.key === k)!.objective;

    expect(chave(roupa, "2-especificacoes")).not.toBe(chave(padrao, "2-especificacoes"));
    expect(chave(roupa, "2-especificacoes")).toMatch(/seta/i);
    expect(chave(roupa, "4-ambientada")).toMatch(/cena/i);
  });

  it("conjunto desconhecido cai no padrao", () => {
    expect(imageSetFor("desconhecido")).toBe(IMAGE_SET);
  });
});

// PROVA DE NAO-REGRESSAO DO PADRAO: os hashes abaixo foram tirados da saida de
// buildPrompt ANTES de o conjunto chegar nele (Fase 2, revisao final). Se algum
// quebrar, o conjunto padrao mudou - o que so pode acontecer de proposito.
// Pra regerar: sha256 dos 16 bytes iniciais de cada prompt (mesmo brief abaixo).
const BRIEF = {
  categoria: "cat",
  dna_visual: "dna",
  cor_destaque: { nome: "azul", hex: "#00f" },
  tema_mundo: "tema",
  tipografia: "tipo",
  tom_de_voz: "tom",
  img1_fundo: "foco",
  img2_specs: { headline: "h", subheadline: "s", itens: [{ titulo: "t", descricao: "d" }], beneficios_rodape: ["Leve"] },
  img3_avaliacoes: { headline: "h", subheadline: "s", cards: [{ iniciais: "M.S.", texto: "otimo" }], beneficios_rodape: ["Leve"] },
  img4_ambiente: { cena: "c", uso: "u", luz: "l", escala: "e" },
};

const CASOS: Record<string, Record<string, unknown>> = {
  "sem-brief-codex": { title: "T", desc: "D" },
  "sem-brief-openai": { title: "T", desc: "D", target: "openai" },
  "com-brief-codex": { title: "T", desc: "D", artDirection: BRIEF },
  "com-brief-openai": { title: "T", desc: "D", artDirection: BRIEF, target: "openai" },
  "scene-only": { title: "T", desc: "D", artDirection: BRIEF, target: "openai", sceneOnly: true },
};

const HASHES: Array<[string, string, string]> = [
  ["1-fundo-branco", "sem-brief-codex", "c61bbb8ae1972fe4"],
  ["1-fundo-branco", "sem-brief-openai", "543183aed8faa491"],
  ["1-fundo-branco", "com-brief-codex", "35c0e87bd5b636a6"],
  ["1-fundo-branco", "com-brief-openai", "c7a472457bca73c5"],
  ["1-fundo-branco", "scene-only", "c7a472457bca73c5"],
  ["2-especificacoes", "sem-brief-codex", "932c2a5a8d4e0559"],
  ["2-especificacoes", "sem-brief-openai", "5e13fee10bfce85c"],
  ["2-especificacoes", "com-brief-codex", "b7b5b57a323655fb"],
  ["2-especificacoes", "com-brief-openai", "5b09c03fe50cfa30"],
  ["2-especificacoes", "scene-only", "d4b4293d39037295"],
  ["3-avaliacoes", "sem-brief-codex", "86f7fe642daa4861"],
  ["3-avaliacoes", "sem-brief-openai", "0bf3a06ff22ebd6b"],
  ["3-avaliacoes", "com-brief-codex", "fa2bbd3f2a3a03d9"],
  ["3-avaliacoes", "com-brief-openai", "74057d7acc92aeff"],
  ["3-avaliacoes", "scene-only", "94c8d6b6157905fa"],
  ["4-ambientada", "sem-brief-codex", "92d4e213f93bbf28"],
  ["4-ambientada", "sem-brief-openai", "24f808a6c9349d1a"],
  ["4-ambientada", "com-brief-codex", "96ac15ff2abaa915"],
  ["4-ambientada", "com-brief-openai", "073a7fedc433202d"],
  ["4-ambientada", "scene-only", "073a7fedc433202d"],
];

const arte = (conjunto: string, key: string) =>
  imageSetFor(conjunto).find((i: { key: string }) => i.key === key)!;

const prompt = (conjunto: string, key: string, extra: Record<string, unknown> = {}) =>
  buildPrompt(arte(conjunto, key), { title: "T", desc: "D", ...extra, ...(conjunto === "padrao" ? {} : { imageSet: conjunto }) });

// Os hashes das artes 2 e 3 mudaram em 2026-09-01: REGRA_DADO_FICHA (peso/medida
// de embalagem, NCM e codigo de barras nunca viram texto na imagem) saiu do
// conjunto roupa e passou a valer no padrao tambem. Os da arte 1 mudaram na mesma
// data por outro motivo: o objetivo dela dizia "fundo branco puro OU CINZA MUITO
// CLARO" e o modelo escolhia o cinza (achado do dono) - agora e branco puro, sem
// alternativa. So a arte 4 segue com o hash original.
//
// Em 2026-09-02 os 20 mudaram de uma vez: a proibicao de MARCA D'AGUA entrou em
// COMMON_RULES_BASE, que vale pras 4 artes nos dois alvos (pedido do dono, "nao
// pode possuir marca dagua nas imagens").
// Mudou de novo sem intencao? E regressao.
describe("conjunto padrao nao muda (byte a byte)", () => {
  it.each(HASHES)("%s / %s", (key, caso, hash) => {
    const out = buildPrompt(arte("padrao", key), CASOS[caso]);
    expect(createHash("sha256").update(out).digest("hex").slice(0, 16)).toBe(hash);
  });

  it("passar imageSet=padrao explicito da o mesmo prompt de nao passar nada", () => {
    for (const [key] of HASHES) {
      const img = arte("padrao", key);
      expect(buildPrompt(img, { title: "T", desc: "D", imageSet: "padrao" })).toBe(buildPrompt(img, { title: "T", desc: "D" }));
    }
  });
});

describe("conjunto roupa: o prompt nao contradiz a arte", () => {
  it("4-ambientada: a grade de cenas nao leva proibicao de grade/colagem", () => {
    const p = prompt("roupa", "4-ambientada");
    expect(p).not.toContain("sem montagem, colagem, grade");
    expect(p).toContain("grade de cenas");
  });

  it("4-ambientada: sem cena de uso unica, sem ambientacao por categoria e sem modelo JSON da foto 4", () => {
    const comBrief = prompt("roupa", "4-ambientada", { artDirection: BRIEF });
    expect(comBrief).not.toContain("CENA DE USO DESTA IMAGEM");
    const semBrief = prompt("roupa", "4-ambientada");
    expect(semBrief).not.toContain("Ambientacao conforme a categoria deduzida");
    expect(semBrief).not.toContain("ESPECIFICACAO EXATA DESTA IMAGEM");
  });

  it("4-ambientada: e tratada como arte COM grafismo (rotulos, pilulas, rodape de icones)", () => {
    expect(arte("roupa", "4-ambientada").withGraphics).toBe(true);
    expect(prompt("roupa", "4-ambientada")).toContain("Estilo visual (infografico PREMIUM de marketplace");
  });

  it("as QUATRO artes tem modelo: sem proibicao de rosto e sem POSE_APOIADA, mas com anatomia completa", () => {
    for (const key of ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]) {
      const p = prompt("roupa", key);
      expect(p).not.toContain("Sem rosto humano visivel");
      expect(p).not.toContain(POSE_APOIADA);
      expect(p).toContain("ANATOMIA COMPLETA");
    }
  });

  // Caso real 2026-08-31 (SKU 7861ST): a foto principal saiu com a crianca
  // vestindo a peca e a cabeca cortada no queixo, porque a 1 era a arte do
  // padrao e herdava "sem rosto humano visivel".
  it("1-fundo-branco: modelo de corpo inteiro, sem cortar cabeca e sem cabide/manequim", () => {
    const p = prompt("roupa", "1-fundo-branco");
    expect(p).toContain("VESTIDA por um modelo");
    expect(p).toContain("entra INTEIRO no quadro");
    expect(p).toMatch(/PROIBIDO cortar a cabeca/);
    expect(p).toMatch(/sem cabide, sem manequim, sem flat lay/);
  });

  // O brief manda "use SO estes 3" no rodape e o objetivo mandava "4 icones":
  // a arte obedecia o 4 e completava com um rotulo inventado.
  it("2-especificacoes: o rodape segue a copy, nao um numero fixo de icones", () => {
    const objetivo = arte("roupa", "2-especificacoes").objective as string;
    expect(objetivo).not.toMatch(/faixa branca arredondada com 4 icones/);
    expect(objetivo).toMatch(/UM icone por rotulo da faixa inferior da copy/);
    expect(objetivo).toMatch(/PROIBIDO completar a faixa/);
  });

  it("nenhuma arte de roupa herda o angulo nem o layout do padrao", () => {
    for (const key of ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]) {
      const p = prompt("roupa", key);
      expect(p).not.toContain("Gire a camera");
      expect(p).not.toContain("Coluna de conteudo a ESQUERDA");
    }
  });
});
