import { describe, expect, it, vi } from "vitest";
import { rodarVarredura } from "@/lib/opportunities/scan-runner";
import { parseScanCsv, parseCusto } from "@/lib/opportunities/scan-csv";

const semEspera = { intervaloMs: 0, dormir: async () => {} };

function filaDe(nomes: string[]) {
  let indice = 0;
  return vi.fn(async (url: string) => {
    if (url.endsWith("/next")) {
      if (indice >= nomes.length) return { ok: true, done: true };
      const nome = nomes[indice++];
      return {
        ok: true, done: false, restantes: nomes.length - indice + 1,
        item: { id: `item-${nome}`, nome, searchUrl: `https://lista.mercadolivre.com.br/${nome}` }
      };
    }
    return { ok: true, gravados: 3 };
  });
}

describe("parseCusto", () => {
  it("le o formato brasileiro sem inverter milhar e decimal", () => {
    // Trocar os dois transformaria R$ 1.234 em R$ 1,23 - erro que passa
    // despercebido porque o numero continua plausivel.
    expect(parseCusto("R$ 1.234,56")).toBe(1234.56);
    expect(parseCusto("8,50")).toBe(8.5);
    expect(parseCusto("31.00")).toBe(31);
    expect(parseCusto("0")).toBeNull();
    expect(parseCusto("")).toBeNull();
  });
});

describe("parseScanCsv", () => {
  it("importa nome e custo e reporta as linhas descartadas com o motivo", () => {
    const { products, skipped } = parseScanCsv(
      'Nome,Custo,SKU\nBlusa Termica,"R$ 18,90",B1\n,10,X\nKit 2,,Y\n'
    );
    expect(products).toEqual([{ name: "Blusa Termica", cost: 18.9, code: "B1" }]);
    expect(skipped).toEqual([{ line: 3, reason: "sem_nome" }, { line: 4, reason: "sem_custo" }]);
  });
});

describe("rodarVarredura", () => {
  it("percorre a fila ate o servidor dizer que acabou", async () => {
    const fetchJson = filaDe(["a", "b", "c"]);
    const capturar = vi.fn(async () => ({ ok: true, cards: [{}] }));
    const r = await rodarVarredura({ batchId: "b1", capturar, fetchJson, ...semEspera });
    expect(r).toMatchObject({ feitos: 3, falhas: 0, interrompida: false });
    expect(capturar).toHaveBeenCalledTimes(3);
  });

  it("falha de um produto nao derruba a rodada", async () => {
    const fetchJson = filaDe(["a", "b", "c"]);
    let vez = 0;
    const capturar = vi.fn(async () => {
      vez += 1;
      return vez === 2 ? { ok: false, error: "parser vazio" } : { ok: true, cards: [{}] };
    });
    const r = await rodarVarredura({ batchId: "b1", capturar, fetchJson, ...semEspera });
    expect(r.feitos).toBe(2);
    expect(r.falhas).toBe(1);
    expect(r.erros[0]).toMatchObject({ produto: "b", motivo: "parser vazio" });
  });

  it("para quando o operador pede, sem consumir o resto da fila", async () => {
    const fetchJson = filaDe(["a", "b", "c"]);
    const capturar = vi.fn(async () => ({ ok: true, cards: [{}] }));
    let feitos = 0;
    const r = await rodarVarredura({
      batchId: "b1", capturar, fetchJson, ...semEspera,
      deveParar: () => feitos >= 1,
      onProgresso: (p) => { feitos = p.feitos; }
    });
    expect(r.interrompida).toBe(true);
    expect(capturar).toHaveBeenCalledTimes(1);
  });

  it("respeita o ritmo entre produtos (nao abre aba em rajada)", async () => {
    const fetchJson = filaDe(["a", "b"]);
    const dormir = vi.fn(async () => {});
    await rodarVarredura({
      batchId: "b1", capturar: async () => ({ ok: true, cards: [{}] }),
      fetchJson, intervaloMs: 4000, dormir
    });
    expect(dormir).toHaveBeenCalledWith(4000);
    expect(dormir).toHaveBeenCalledTimes(2);
  });
});
