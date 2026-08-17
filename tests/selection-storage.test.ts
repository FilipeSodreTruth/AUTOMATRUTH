import { describe, expect, it } from "vitest";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";

// Guarda em memoria (Map no modulo), nao em sessionStorage/localStorage:
// sobrevive a navegacao SPA (o modulo continua carregado), zera num F5 de
// verdade - isso so acontece de fato ao recarregar a pagina, entao nao da
// pra testar aqui (o modulo so reseta se o processo reiniciar).
describe("selection-storage", () => {
  it("salva e recupera a lista de ids", () => {
    saveSelectionIds("chave-teste-1", ["a", "b", "c"]);
    expect(loadSelectionIds("chave-teste-1")).toEqual(["a", "b", "c"]);
  });

  it("lista vazia remove a chave em vez de guardar array vazio", () => {
    saveSelectionIds("chave-teste-2", ["a"]);
    saveSelectionIds("chave-teste-2", []);
    expect(loadSelectionIds("chave-teste-2")).toEqual([]);
  });

  it("chave inexistente devolve lista vazia", () => {
    expect(loadSelectionIds("nunca-usada")).toEqual([]);
  });

  it("chaves diferentes nao se misturam (selecao por projeto)", () => {
    saveSelectionIds("projeto-a", ["1", "2"]);
    saveSelectionIds("projeto-b", ["3"]);
    expect(loadSelectionIds("projeto-a")).toEqual(["1", "2"]);
    expect(loadSelectionIds("projeto-b")).toEqual(["3"]);
  });
});
