import { describe, expect, it } from "vitest";
import { parseSizeChart, sizeChartFromPaste, sizeChartSkeleton, validateSizeChart } from "@/lib/size-chart";

describe("sizeChartSkeleton", () => {
  it("tira os tamanhos do atributo Tamanho das variacoes, sem repetir e na ordem de entrada", () => {
    const chart = sizeChartSkeleton([
      "Cor:Azul;Tamanho:4",
      "Cor:Azul;Tamanho:6",
      "Cor:Rosa;Tamanho:4",
      "Cor:Rosa;Tamanho:8"
    ]);
    expect(chart.rows.map((r) => r.size)).toEqual(["4", "6", "8"]);
    expect(chart.rows[0].values).toEqual(chart.columns.map(() => ""));
  });

  it("sem atributo de tamanho reconhecivel, devolve tabela sem linhas (operador monta na mao)", () => {
    expect(sizeChartSkeleton(["Baby Doll Girafa", "Outro nome qualquer"]).rows).toEqual([]);
  });

  it("aceita colunas informadas", () => {
    const chart = sizeChartSkeleton(["Tamanho:P"], ["Busto", "Cintura"]);
    expect(chart.columns).toEqual(["Busto", "Cintura"]);
    expect(chart.rows).toEqual([{ size: "P", values: ["", ""] }]);
  });
});

describe("sizeChartFromPaste", () => {
  it("le colado do Excel: primeira linha cabecalho, primeira coluna tamanho", () => {
    const chart = sizeChartFromPaste("Tamanho\tLargura\tComprimento\n4\t38\t58\n6\t40\t60")!;
    expect(chart.columns).toEqual(["Largura", "Comprimento"]);
    expect(chart.rows).toEqual([
      { size: "4", values: ["38", "58"] },
      { size: "6", values: ["40", "60"] }
    ]);
  });

  it("aceita CSV e ignora linha vazia", () => {
    const chart = sizeChartFromPaste("Tamanho,Busto\n\nP,38\nM,40\n")!;
    expect(chart.columns).toEqual(["Busto"]);
    expect(chart.rows.map((r) => r.size)).toEqual(["P", "M"]);
  });

  it("texto sem linha de dado devolve null", () => {
    expect(sizeChartFromPaste("Tamanho\tLargura")).toBeNull();
    expect(sizeChartFromPaste("   ")).toBeNull();
  });
});

describe("validateSizeChart", () => {
  const ok = { columns: ["Largura"], rows: [{ size: "4", values: ["38"] }] };

  it("tabela boa passa", () => {
    expect(validateSizeChart(ok)).toBeNull();
  });

  it("recusa tabela sem linha, sem coluna, com tamanho vazio ou com linha de tamanho errado", () => {
    expect(validateSizeChart({ columns: ["Largura"], rows: [] })).toMatch(/tamanho/i);
    expect(validateSizeChart({ columns: [], rows: [{ size: "4", values: [] }] })).toMatch(/coluna/i);
    expect(validateSizeChart({ columns: ["Largura"], rows: [{ size: "  ", values: ["38"] }] })).toMatch(/tamanho/i);
    expect(validateSizeChart({ columns: ["Largura", "Manga"], rows: [{ size: "4", values: ["38"] }] })).toMatch(/coluna/i);
  });
});

describe("parseSizeChart", () => {
  it("le o JSON salvo e recusa lixo", () => {
    expect(parseSizeChart(JSON.stringify({ columns: ["Largura"], rows: [{ size: "4", values: ["38"] }] })))
      .toEqual({ columns: ["Largura"], rows: [{ size: "4", values: ["38"] }] });
    expect(parseSizeChart(null)).toBeNull();
    expect(parseSizeChart("{}")).toBeNull();
    expect(parseSizeChart("nao e json")).toBeNull();
  });
});
