import { describe, expect, it } from "vitest";
import { recalculateScanSelection } from "@/lib/opportunities/scan-selection";
import { selectionFixture } from "./fixtures/opportunities/scan-selection";
import { vereditoParaCsv } from "@/lib/opportunities/scan-export-csv";

describe("recomparação com preços-alvo oficiais já calculados", () => {
  it("retira anúncios errados e atualiza mercado, diferença e os quatro vereditos", () => {
    const { item, previous } = selectionFixture();
    const result = recalculateScanSelection(item, previous, ["c1"]);
    expect(result.mercado).toEqual({ min: 20, mediana: 20, max: 20 });
    expect(result.veredito).toBe("nao_competitivo");
    expect(result.faltaBaixar).toBe(25);
    expect(result.faltaBaixarPercent).toBe(125);
    expect(result.precoAlvo).toBe(45);
    expect(Object.values(result.cenarios).map(c => c.precoAlvo)).toEqual([45, 45, 45, 45]);
    expect(Object.values(result.cenarios).every(c => c.veredito === "nao_competitivo")).toBe(true);
    expect(result.perfilDoMercado.total).toBe(1);
    expect(result.anuncios).toHaveLength(3);
    expect(result.motivos).toContain("amostra:manual_pequena");
    expect(previous.anuncios.filter(a => a.naFaixa)).toHaveLength(3);
  });

  it("mantém as cotações ao desmarcar todos e permite selecionar novamente", () => {
    const { item, previous } = selectionFixture();
    const empty = recalculateScanSelection(item, previous, []);
    expect(empty.bloqueio).toBe("sem_concorrente");
    expect(empty.veredito).toBeNull();
    expect(empty.mercado).toBeNull();
    expect(empty.anuncios).toHaveLength(3);
    expect(empty.cenarios.classico_comprador.precoAlvo).toBe(45);
    expect(empty.cenarios.classico_comprador.veredito).toBeNull();
    const restored = recalculateScanSelection(item, empty, ["c2"]);
    expect(restored.bloqueio).toBeNull();
    expect(restored.veredito).toBe("muito_competitivo");
    expect(restored.mercado?.mediana).toBe(60);
  });

  it("não inventa cotação quando os cenários estavam indisponíveis", () => {
    const { item, previous } = selectionFixture();
    const unavailable = { ...previous, cenarioUsado: null, bloqueio: "cotacao_indisponivel", cenarios: Object.fromEntries(Object.entries(previous.cenarios).map(([k, c]) => [k, { ...c, precoAlvo: null, veredito: null }])) } as typeof previous;
    const result = recalculateScanSelection(item, unavailable, ["c2"]);
    expect(result.bloqueio).toBe("cotacao_indisponivel");
    expect(result.precoAlvo).toBeNull();
    expect(result.mercado?.mediana).toBe(60);
  });

  it("a planilha contém somente os escolhidos no top3 e sinaliza a comparação manual", () => {
    const { item, previous } = selectionFixture();
    const result = recalculateScanSelection(item, previous, ["c2"]);
    const row = vereditoParaCsv({ produtos: [result] }).split("\r\n")[1].split(";");
    expect(row[5]).toBe("Muito competitivo");
    expect(row[13]).toBe("60,00");
    expect(row[15]).toBe("1");
    expect(row[18]).toBe("https://example.com/c2");
    expect(row[21]).toBe("");
    expect(row[25]).toMatch(/manual.*1 anúncio/i);
  });
});
