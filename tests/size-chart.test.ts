import { describe, expect, it } from "vitest";
import { normalizeSizeChart, parseSizeChart, sizeChartFromPaste, sizeChartSkeleton, validateSizeChart } from "@/lib/size-chart";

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

  it("recusa coluna sem nome, dizendo qual coluna preencher", () => {
    // O esqueleto nasce com colunas nomeadas, mas addColumn empurra "" - antes
    // isso passava e o PNG saia com cabecalho em branco.
    const msg = validateSizeChart({ columns: ["Largura", "  "], rows: [{ size: "4", values: ["38", "20"] }] });
    expect(msg).toMatch(/coluna 2/i);
    expect(validateSizeChart({ columns: [""], rows: [{ size: "4", values: ["38"] }] })).toMatch(/coluna 1/i);
  });

  it("recusa celula de medida em branco, dizendo qual coluna e qual tamanho", () => {
    const msg = validateSizeChart({
      columns: ["Largura", "Comprimento"],
      rows: [{ size: "4", values: ["38", "  "] }]
    });
    expect(msg).toContain("Comprimento");
    expect(msg).toContain("4");
    // Tabela nova, direto do esqueleto (todas as celulas vazias), nao publica.
    expect(validateSizeChart(sizeChartSkeleton(["Cor:Azul;Tamanho:4"]))).not.toBeNull();
  });

  it("recusa tamanho repetido, dizendo qual tamanho esta duplicado", () => {
    const msg = validateSizeChart({
      columns: ["Largura"],
      rows: [
        { size: "4", values: ["38"] },
        { size: "4", values: ["40"] }
      ]
    });
    expect(msg).toMatch(/tamanho/i);
    expect(msg).toContain("4");
  });

  it("nunca lanca excecao: size numerico ou values ausente viram mensagem, nao crash", () => {
    // @ts-expect-error entrada malformada de proposito, pra provar que nao quebra
    expect(() => validateSizeChart({ columns: ["Largura"], rows: [{ size: 4, values: ["38"] }] })).not.toThrow();
    // @ts-expect-error idem
    expect(validateSizeChart({ columns: ["Largura"], rows: [{ size: 4, values: ["38"] }] })).toMatch(/tamanho/i);

    // @ts-expect-error values ausente
    expect(() => validateSizeChart({ columns: ["Largura"], rows: [{ size: "4" }] })).not.toThrow();
    // @ts-expect-error idem
    expect(validateSizeChart({ columns: ["Largura"], rows: [{ size: "4" }] })).toMatch(/coluna/i);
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

  it("recusa linha com values fora do formato de array (ex.: string em vez de array)", () => {
    expect(parseSizeChart(JSON.stringify({ columns: ["Largura"], rows: [{ size: "4", values: "3" }] }))).toBeNull();
  });
});

describe("normalizeSizeChart", () => {
  it("tira so o espaco em volta, sem mexer no valor", () => {
    expect(normalizeSizeChart({
      columns: [" Largura ", "Comprimento"],
      rows: [{ size: " 4", values: ["38 ", " 20,5"] }],
      note: " sem elastico "
    })).toEqual({
      columns: ["Largura", "Comprimento"],
      rows: [{ size: "4", values: ["38", "20,5"] }],
      note: "sem elastico"
    });
  });

  it("sem note continua sem note", () => {
    expect(normalizeSizeChart({ columns: ["Largura"], rows: [{ size: "4", values: ["38"] }] }))
      .toEqual({ columns: ["Largura"], rows: [{ size: "4", values: ["38"] }] });
  });
});
