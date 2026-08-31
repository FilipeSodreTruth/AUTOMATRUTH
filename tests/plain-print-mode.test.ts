import { describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo)
import { buildPrompt, imageSetFor, NO_MODEL, OTHER_MODEL, PLAIN_PRINT, POSE_APOIADA, SCENE_NEUTRAL } from "../scripts/image-prompt.mjs";
import { comAvisoIlustrativo } from "../lib/erp-export-shared";

const arte = (conjunto: string, key: string) =>
  imageSetFor(conjunto).find((i: { key: string }) => i.key === key)!;

const prompt = (key: string, extra: Record<string, unknown> = {}) =>
  buildPrompt(arte("roupa", key), { title: "T", desc: "D", imageSet: "roupa", ...extra });

describe("modo sem estampa no prompt de imagem", () => {
  it("desligado por padrao: nenhuma arte ganha a excecao", () => {
    for (const key of ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]) {
      expect(prompt(key)).not.toContain("EXCECAO DE ESTAMPA");
    }
  });

  it("ligado: as 4 artes recebem a excecao", () => {
    for (const key of ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]) {
      expect(prompt(key, { plainPrint: true })).toContain("EXCECAO DE ESTAMPA");
    }
  });

  // O FIDELITY manda reproduzir logo e estampa exatamente como na referencia -
  // o oposto desta excecao. Regra generica longe perde pra especifica perto, entao
  // a excecao TEM que vir depois; se alguem inverter a ordem, o modo para de valer.
  it("a excecao vem DEPOIS do bloco de fidelidade que ela sobrepoe", () => {
    const p = prompt("1-fundo-branco", { plainPrint: true });
    expect(p.indexOf("EXCECAO DE ESTAMPA")).toBeGreaterThan(p.indexOf("Fidelidade obrigatoria ao produto"));
  });

  it("manda deixar liso e PROIBE inventar outra estampa no lugar", () => {
    expect(PLAIN_PRINT).toMatch(/COMPLETAMENTE LISA/);
    expect(PLAIN_PRINT).toMatch(/NAO substitua por outra arte/);
    // Poa/listra/textura sao da malha, nao da arte licenciada - continuam iguais.
    expect(PLAIN_PRINT).toMatch(/poa, listra, xadrez/);
  });

  it("vale tambem no conjunto padrao (a estampa nao e exclusividade de roupa)", () => {
    const p = buildPrompt(arte("padrao", "1-fundo-branco"), { title: "T", desc: "D", plainPrint: true });
    expect(p).toContain("EXCECAO DE ESTAMPA");
  });
});

describe("aviso de foto ilustrativa na descricao exportada", () => {
  it("produto normal nao ganha aviso nenhum", () => {
    expect(comAvisoIlustrativo("<p>Pijama</p>", false)).toBe("<p>Pijama</p>");
    expect(comAvisoIlustrativo("<p>Pijama</p>", null)).toBe("<p>Pijama</p>");
  });

  it("produto sem estampa ganha o aviso no fim", () => {
    const out = comAvisoIlustrativo("<p>Pijama</p>", true);
    expect(out.startsWith("<p>Pijama</p>")).toBe(true);
    expect(out).toMatch(/Imagens ilustrativas/);
  });

  // Re-exportar o mesmo produto nao pode empilhar o aviso.
  it("e idempotente", () => {
    const once = comAvisoIlustrativo("<p>Pijama</p>", true);
    expect(comAvisoIlustrativo(once, true)).toBe(once);
  });

  it("descricao vazia continua vazia (nao vira so o aviso)", () => {
    expect(comAvisoIlustrativo("", true)).toBe("");
  });
});

// A OpenAI recusa camisola/moda intima com safety_violations=[sexual] mesmo com
// moderation=low (o nivel menos restritivo da API). Caso real 2026-08-31: 9
// produtos do Shop do Pijama, e a MESMA foto de referencia gerou 3 slots e foi
// recusada no 4o - ou seja, o gatilho e a CENA, nao a foto anexada.
describe("escada de conteudo sensivel", () => {
  it("nivel 0 (normal) nao injeta contorno nenhum", () => {
    const p = prompt("4-ambientada");
    expect(p).not.toContain("CENA NEUTRA");
    expect(p).not.toContain("SEM PESSOA NA IMAGEM");
  });

  it("nivel 1 poe cena neutra e mantem a modelo", () => {
    const p = prompt("4-ambientada", { sensitiveLevel: 1 });
    expect(p).toContain("CENA NEUTRA");
    expect(p).not.toContain("SEM PESSOA NA IMAGEM");
    // A modelo continua: a proibicao generica de rosto segue fora.
    expect(p).not.toContain("Sem rosto humano visivel");
  });

  // Degrau 2 TROCA a modelo, nao tira. A fidelidade obrigatoria e do PRODUTO -
  // a pessoa que veste nao e o produto, e a foto vestida e a que vende.
  it("nivel 2 troca a modelo e MANTEM gente na foto", () => {
    const p = prompt("4-ambientada", { sensitiveLevel: 2 });
    expect(p).toContain("CENA NEUTRA");        // o degrau anterior continua valendo
    expect(p).toContain("OUTRA MODELO");
    expect(p).not.toContain("SEM PESSOA NA IMAGEM");
    expect(p).not.toContain("Sem rosto humano visivel"); // ainda ha modelo
  });

  it("nivel 3 (ultimo) tira a pessoa e devolve a proibicao generica de rosto", () => {
    const p = prompt("4-ambientada", { sensitiveLevel: 3 });
    expect(p).toContain("OUTRA MODELO");
    expect(p).toContain("SEM PESSOA NA IMAGEM");
    expect(p).toContain("Sem rosto humano visivel");
    expect(p).toContain(POSE_APOIADA); // peca sozinha volta a se apoiar
  });

  // Sem isso o nivel 3 nao teria efeito: o objetivo do slot 1 de roupa manda o
  // oposto ("PROIBIDO mostrar a peca sozinha: sem cabide, sem manequim").
  it("o bloco sem-pessoa vem DEPOIS do objetivo do slot que ele sobrepoe", () => {
    const p = prompt("1-fundo-branco", { sensitiveLevel: 3 });
    expect(p).toContain("PROIBIDO mostrar a peca sozinha");
    expect(p.indexOf("SEM PESSOA NA IMAGEM")).toBeGreaterThan(p.indexOf("Objetivo desta imagem"));
  });

  it("trocar a modelo nao pode mudar a faixa etaria (viraria outro produto)", () => {
    expect(OTHER_MODEL).toMatch(/NAO reproduza a modelo da foto de referencia/);
    expect(OTHER_MODEL).toMatch(/mesma FAIXA ETARIA/);
    expect(OTHER_MODEL).toMatch(/A PECA nao muda em nada/);
  });

  it("cena neutra ataca o que empilha conotacao, nao a peca", () => {
    expect(SCENE_NEUTRAL).toMatch(/PROIBIDO na imagem: cama/);
    expect(SCENE_NEUTRAL).toMatch(/EM PE/);
    expect(SCENE_NEUTRAL).toMatch(/PROIBIDO close ou recorte/);
  });

  it("sem-pessoa usa manequim invisivel, nao cabide nem peca dobrada", () => {
    expect(NO_MODEL).toMatch(/MANEQUIM INVISIVEL/);
    expect(NO_MODEL).toMatch(/PROIBIDO cabide/);
  });

  // Os dois contornos sao independentes: peca licenciada E sensivel acumula.
  it("convive com o modo sem estampa", () => {
    const p = prompt("2-especificacoes", { plainPrint: true, sensitiveLevel: 3 });
    expect(p).toContain("EXCECAO DE ESTAMPA");
    expect(p).toContain("SEM PESSOA NA IMAGEM");
  });
});
