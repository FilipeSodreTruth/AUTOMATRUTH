import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadFilteredQueue, posicaoNaFila, saveFilteredQueue } from "@/lib/filtered-queue";

// localStorage falso: os testes rodam em ambiente node (convencao do repo).
function fakeStorage(quebrado = false) {
  const dados = new Map<string, string>();
  return {
    getItem: (k: string) => { if (quebrado) throw new Error("bloqueado"); return dados.get(k) ?? null; },
    setItem: (k: string, v: string) => { if (quebrado) throw new Error("bloqueado"); dados.set(k, v); }
  };
}

const usarStorage = (s: unknown) => vi.stubGlobal("window", { localStorage: s });

describe("filtered-queue", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("guarda e devolve a fila na ordem exibida", () => {
    usarStorage(fakeStorage());
    saveFilteredQueue("proj", ["c", "a", "b"]);
    expect(loadFilteredQueue("proj")).toEqual(["c", "a", "b"]);
  });

  it("cada projeto tem a sua fila", () => {
    usarStorage(fakeStorage());
    saveFilteredQueue("proj-1", ["a"]);
    saveFilteredQueue("proj-2", ["b"]);
    expect(loadFilteredQueue("proj-1")).toEqual(["a"]);
    expect(loadFilteredQueue("proj-2")).toEqual(["b"]);
  });

  it("projeto sem fila devolve vazio (cai no fallback do servidor)", () => {
    usarStorage(fakeStorage());
    expect(loadFilteredQueue("nunca-visitado")).toEqual([]);
  });

  // A fila e conveniencia: modo anonimo ou storage cheio nao pode derrubar a
  // pagina do produto.
  it("storage bloqueado nao lanca, nem ao gravar nem ao ler", () => {
    usarStorage(fakeStorage(true));
    expect(() => saveFilteredQueue("proj", ["a"])).not.toThrow();
    expect(loadFilteredQueue("proj")).toEqual([]);
  });

  it("conteudo corrompido nao lanca", () => {
    const s = fakeStorage();
    s.setItem("automatruth:fila:proj", "{isso nao e json");
    usarStorage(s);
    expect(loadFilteredQueue("proj")).toEqual([]);
  });

  it("descarta entradas que nao sao id", () => {
    const s = fakeStorage();
    s.setItem("automatruth:fila:proj", JSON.stringify(["a", null, 7, "", "b"]));
    usarStorage(s);
    expect(loadFilteredQueue("proj")).toEqual(["a", "b"]);
  });

  it("projeto vazio nao grava nem le", () => {
    usarStorage(fakeStorage());
    saveFilteredQueue("", ["a"]);
    expect(loadFilteredQueue("")).toEqual([]);
  });
});

// A fila e FIXA (decisao do dono): revisar um produto NAO o tira dela. Estes
// testes travam justamente isso - a posicao so depende da fila guardada.
describe("posicaoNaFila", () => {
  // Fila do projeto inteiro, que o servidor calcula.
  const doProjeto = { prevId: "p2", nextId: "p4", posicao: 3, total: 300, filtrada: false };

  it("navega entre os filtrados, nao entre os vizinhos do projeto", () => {
    // Filtro "Falta revisar" deu 3 produtos; estou no do meio.
    expect(posicaoNaFila(["p3", "p100", "p250"], "p100", doProjeto)).toEqual({
      prevId: "p3",
      nextId: "p250",
      posicao: 2,
      total: 3,
      filtrada: true
    });
  });

  it("primeiro da fila nao tem Anterior; ultimo nao tem Proximo", () => {
    const fila = ["a", "b", "c"];
    expect(posicaoNaFila(fila, "a", doProjeto).prevId).toBeNull();
    expect(posicaoNaFila(fila, "a", doProjeto).nextId).toBe("b");
    expect(posicaoNaFila(fila, "c", doProjeto).nextId).toBeNull();
    expect(posicaoNaFila(fila, "c", doProjeto).prevId).toBe("b");
  });

  it("produto fora da fila cai na fila do projeto (link direto, busca)", () => {
    expect(posicaoNaFila(["a", "b"], "veio-de-outro-lugar", doProjeto)).toEqual(doProjeto);
  });

  it("fila ainda nao lida (servidor) usa o fallback", () => {
    expect(posicaoNaFila(null, "p3", doProjeto)).toEqual(doProjeto);
  });

  it("fila vazia usa o fallback", () => {
    expect(posicaoNaFila([], "p3", doProjeto)).toEqual(doProjeto);
  });

  it("sem filtro (fila = projeto inteiro) nao se anuncia como filtrada", () => {
    const semFiltro = { prevId: "a", nextId: "c", posicao: 2, total: 3, filtrada: false };
    expect(posicaoNaFila(["a", "b", "c"], "b", semFiltro).filtrada).toBe(false);
  });

  it("produto unico na fila: sem Anterior e sem Proximo", () => {
    expect(posicaoNaFila(["so-esse"], "so-esse", doProjeto)).toEqual({
      prevId: null,
      nextId: null,
      posicao: 1,
      total: 1,
      filtrada: true
    });
  });
});
