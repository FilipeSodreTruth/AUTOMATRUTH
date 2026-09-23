import { describe, expect, it } from "vitest";
import { numerosSemFonte } from "../lib/ai-copy";

// Casos reais do comparativo de 2026-09-23 (Ferragem Sandi).
describe("numerosSemFonte", () => {
  it("serra copo: acusa os diametros que os dados nao informam", () => {
    const fonte = "Com nove serras de diferentes diâmetros, de 19mm a 64mm, este kit";
    const desc = "<p>Diâmetros das Serras Copo: 19mm, 22mm, 29mm e 64mm</p>";
    expect(numerosSemFonte(desc, fonte)).toEqual(["22mm", "29mm"]);
  });

  it("nao acusa medida que esta nos dados, com virgula ou ponto", () => {
    const fonte = "Tinta Acrilica Coralar 3.6 L Branco Fosco, rende 500ml por m";
    expect(numerosSemFonte("<p>Lata de 3,6 Litros, amostra de 500 ml</p>", fonte)).toEqual([]);
  });

  it("numero dentro de outro numero nao conta como fonte", () => {
    // "22" dentro de "2022" nao prova que 22mm existe nos dados.
    expect(numerosSemFonte("<p>Chave de 22mm</p>", "Modelo 2022 da linha Bestfer")).toEqual(["22mm"]);
  });

  it("numero sem unidade e palavra que so comeca com letra de unidade nao entram", () => {
    expect(numerosSemFonte("<p>Garantia de 3 meses, 12 unidades, 5 metros</p>", "nada")).toEqual([]);
  });
});
