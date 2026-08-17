import { describe, it, expect } from "vitest";
import { productToCsvRow, productsToCsv, type ExportProductRow } from "@/lib/sheet-csv";
import { REQUIRED_SPREADSHEET_COLUMNS } from "@/lib/spreadsheet";
import { parseTableToCanonical, emptyCanonicalRow } from "@/lib/spreadsheet-grid";
import { normalizeSpreadsheetRow } from "@/lib/curation-engine";

const prod = (over: Partial<ExportProductRow> = {}): ExportProductRow => ({
  sku: "100",
  originalName: "Faca Chef",
  ncm: "82119100",
  price: 49.9,
  stock: 12,
  cost: 15.5,
  gtin: "7891234567890",
  brand: "Tramontina",
  relationType: "simple",
  productType: null,
  rawSpreadsheetData: JSON.stringify({ Largura: "10", Altura: "3", Profundidade: "35", PesoLiquido: "0,3", DescricaoCliente: "Aço inox", LinkAnuncio: "http://x" }),
  ...over
});

describe("productToCsvRow", () => {
  it("mapeia campos do produto + rawSpreadsheetData nas colunas oficiais", () => {
    const r = productToCsvRow(prod());
    expect(r["Código SKU"]).toBe("100");
    expect(r["Nome do Produto"]).toBe("Faca Chef");
    expect(r["Preço"]).toBe("49,9"); // ponto -> virgula
    expect(r["Estoque"]).toBe("12");
    expect(r["GTIN/EAN (Código de Barras)"]).toBe("7891234567890");
    expect(r["Marca do produto"]).toBe("Tramontina");
    expect(r["Largura do Produto Embalado(cm)"]).toBe("10");
    expect(r["Principais informações do produto"]).toBe("Aço inox");
    expect(r["LinkAnuncio"]).toBe("http://x");
  });

  it("campos atuais do produto tem prioridade sobre o rawSpreadsheetData", () => {
    const r = productToCsvRow(prod({ sku: "NOVO", rawSpreadsheetData: JSON.stringify({ Codigo: "VELHO" }) }));
    expect(r["Código SKU"]).toBe("NOVO");
  });

  it("le Custo do campo real do produto, com virgula decimal", () => {
    const r = productToCsvRow(prod());
    expect(r["Custo"]).toBe("15,5");
  });

  it("Custo nulo cai no fallback do rawSpreadsheetData (Custo/custo)", () => {
    const r = productToCsvRow(prod({ cost: null, rawSpreadsheetData: JSON.stringify({ custo: "8,90" }) }));
    expect(r["Custo"]).toBe("8,90");
  });
});

describe("productsToCsv", () => {
  it("cabecalho = colunas oficiais e escapa celula com ponto-e-virgula", () => {
    const csv = productsToCsv([prod({ originalName: "Faca; grande" })]);
    const [header, line] = csv.split("\r\n");
    expect(header).toBe(REQUIRED_SPREADSHEET_COLUMNS.join(";"));
    expect(line).toContain('"Faca; grande"'); // aspas por causa do ;
  });

  it("gera uma linha por produto", () => {
    const csv = productsToCsv([prod({ sku: "1" }), prod({ sku: "2" })]);
    expect(csv.split("\r\n")).toHaveLength(3); // header + 2
  });
});

describe("round-trip export -> reimportacao (Custo)", () => {
  it("exporta um produto com custo, reimporta o CSV e o custo volta intacto", () => {
    const csv = productsToCsv([prod({ cost: 15.5 })]);
    const { rows } = parseTableToCanonical(csv);
    expect(rows).toHaveLength(1);
    const normalized = normalizeSpreadsheetRow(rows[0]);
    expect(normalized.Custo).toBe("15,5");
  });

  // Regressao do Finding 1: um CSV no formato ANTIGO (antes desta feature existir,
  // ou uma planilha de fornecedor sem coluna de custo) nao tem valor de custo -
  // emptyCanonicalRow() ja inicializa "Custo" como "" pra qualquer coluna ausente,
  // entao normalizeSpreadsheetRow tem que devolver string vazia (nao lixo/undefined)
  // para que o chamador (sheet-sync/route.ts) consiga distinguir "sem custo
  // informado" de "custo explicito" e NAO apague o custo de um produto existente.
  it("linha sem coluna de custo preenchida -> normaliza para string vazia (nao apaga custo em quem consome)", () => {
    const oldFormatRow = emptyCanonicalRow();
    oldFormatRow["Código SKU"] = "100";
    oldFormatRow["Nome do Produto"] = "Faca Chef";
    // Custo deliberadamente NAO preenchido (simula CSV exportado antes da coluna existir).

    const normalized = normalizeSpreadsheetRow(oldFormatRow);
    expect(normalized.Custo).toBe("");
  });
});
