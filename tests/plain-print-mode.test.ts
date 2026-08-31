import { describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo)
import { buildPrompt, imageSetFor, PLAIN_PRINT } from "../scripts/image-prompt.mjs";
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
