// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";

beforeEach(() => {
  window.sessionStorage.clear();
});

describe("selection-storage", () => {
  it("salva e recupera a lista de ids", () => {
    saveSelectionIds("chave-teste", ["a", "b", "c"]);
    expect(loadSelectionIds("chave-teste")).toEqual(["a", "b", "c"]);
  });

  it("lista vazia remove a chave em vez de gravar '[]'", () => {
    saveSelectionIds("chave-teste", ["a"]);
    saveSelectionIds("chave-teste", []);
    expect(window.sessionStorage.getItem("chave-teste")).toBeNull();
    expect(loadSelectionIds("chave-teste")).toEqual([]);
  });

  it("chave inexistente devolve lista vazia", () => {
    expect(loadSelectionIds("nunca-usada")).toEqual([]);
  });

  it("JSON corrompido no sessionStorage nao quebra, devolve vazio", () => {
    window.sessionStorage.setItem("chave-teste", "{nao e json valido");
    expect(loadSelectionIds("chave-teste")).toEqual([]);
  });

  it("valor salvo que nao e um array devolve vazio", () => {
    window.sessionStorage.setItem("chave-teste", JSON.stringify({ nao: "e array" }));
    expect(loadSelectionIds("chave-teste")).toEqual([]);
  });

  it("filtra itens que nao sao string dentro do array salvo", () => {
    window.sessionStorage.setItem("chave-teste", JSON.stringify(["a", 123, null, "b"]));
    expect(loadSelectionIds("chave-teste")).toEqual(["a", "b"]);
  });
});
