import { describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs sem tipos, mesmo padrao do worker
import { IMAGE_SET, imageSetFor } from "../scripts/image-prompt.mjs";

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
    expect(imageSetFor("moveis")).toBe(IMAGE_SET);
  });
});
