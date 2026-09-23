import { describe, expect, it } from "vitest";
import { instrucaoFixaTamanho, termosSemBusca } from "../lib/ai-copy";

const cand = (title: string) => ({ title, name: null }) as any;

describe("termosSemBusca", () => {
  it("linha que nenhum concorrente usa sai; tipo e material (com acento) ficam", () => {
    const p = { originalName: "JOGO 6 TAÇAS CANARY CRISTAL 280ML", brand: "L'Hermitage", candidates: [cand("Jogo 6 Tacas De Vinho Cristal 280ml"), cand("Taças Cristal Relevo")] };
    expect(termosSemBusca(p)).toEqual(["Canary", "Hermitage"]);
  });

  it("linha que aparece nos concorrentes (pet, cosmetico) fica", () => {
    const p = { originalName: "RACAO GOLDEN GATOS CASTRADOS 10KG", brand: "Premier", candidates: [cand("Ração Golden Gatos Castrados Frango 10,1kg Premier")] };
    expect(termosSemBusca(p)).toEqual([]);
  });

  it("sem concorrente nao ha base pra julgar: devolve vazio", () => {
    expect(termosSemBusca({ originalName: "VELA ILUMINATO", brand: null, candidates: [] })).toEqual([]);
  });
});

describe("instrucaoFixaTamanho", () => {
  it("so desliga a trava quando o operador da um numero", () => {
    expect(instrucaoFixaTamanho("título até 45 caracteres")).toBe(true);
    expect(instrucaoFixaTamanho("melhore o titulo, poucos caracteres")).toBe(false);
    expect(instrucaoFixaTamanho(null)).toBe(false);
  });
});
