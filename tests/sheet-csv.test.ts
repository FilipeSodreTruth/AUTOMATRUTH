import { describe, it, expect } from "vitest";
import { productToCsvRow, productsToCsv, type ExportProductRow } from "@/lib/sheet-csv";
import { REQUIRED_SPREADSHEET_COLUMNS } from "@/lib/spreadsheet";
import { parseTableToCanonical, emptyCanonicalRow } from "@/lib/spreadsheet-grid";
import { normalizeSpreadsheetRow } from "@/lib/curation-engine";

const prod = (over: Partial<ExportProductRow> = {}): ExportProductRow => ({
  rowId: "row_2_100",
  blingProductId: null,
  parentSku: null,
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
  it("exporta e relê atributos com ponto e vírgula sem alterar o nome", () => {
    const csv = productsToCsv([prod({ relationType: "variation", rawSpreadsheetData: JSON.stringify({ BlingVariationAttributes: "Cor:Branco;Tamanho:33" }) })]);
    const { rows } = parseTableToCanonical(csv);
    expect(rows[0]["Atributos no Bling"]).toBe("Cor:Branco;Tamanho:33");
    expect(rows[0]["Nome do Produto"]).toBe("Faca Chef");
  });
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
  it("cabecalho = colunas oficiais + identidade no FIM, e escapa celula com ponto-e-virgula", () => {
    const csv = productsToCsv([prod({ originalName: "Faca; grande" })]);
    const [header, line] = csv.split("\r\n");
    // Identidade no fim de proposito: no meio, deslocaria a ordem posicional que
    // o "colar so os dados" memoriza (ColumnMapping).
    expect(header).toBe([...REQUIRED_SPREADSHEET_COLUMNS.slice(0, 2), "SKU do pai", ...REQUIRED_SPREADSHEET_COLUMNS.slice(2), "ID", "ID Bling", "Atributos no Bling"].join(";"));
    expect(line).toContain('"Faca; grande"'); // aspas por causa do ;
  });

  it("gera uma linha por produto", () => {
    const csv = productsToCsv([prod({ sku: "1" }), prod({ sku: "2" })]);
    expect(csv.split("\r\n")).toHaveLength(3); // header + 2
  });
});

describe("round-trip export -> reimportacao (identidade)", () => {
  it("exporta o SKU pai atual, preserva identidade da variacao e reconhece o vinculo editado", () => {
    const csv = productsToCsv([prod({ rowId: "filha", sku: "FILHA1", relationType: "variation", parentSku: "PAI1", rawSpreadsheetData: '{"CodigoPai":"ANTIGO"}' })]);
    const { rows } = parseTableToCanonical(csv.replace(";PAI1", ";PAI2"));
    expect(rows[0]["ID"]).toBe("filha");
    expect(rows[0]["SKU do pai"]).toBe("PAI2");
    expect(normalizeSpreadsheetRow(rows[0]).ParentSku).toBe("PAI2");
  });

  it.each(["CodigoPai", "Código Pai", "ParentSku", "SKU pai"])("reconhece o alias de vinculo %s", header => {
    const { rows } = parseTableToCanonical(`Código SKU;Nome do Produto;${header}\nFILHA;Produto;PAI`);
    expect(rows[0]["SKU do pai"]).toBe("PAI");
  });

  // O ID tem que voltar como RowId: e isso que faz o produto ser RECONHECIDO na
  // reimportacao mesmo com o SKU trocado, em vez de virar produto novo.
  it("ID exportado volta como RowId mesmo com o SKU editado na planilha", () => {
    const csv = productsToCsv([prod({ rowId: "row_2_100", sku: "100", blingProductId: "99887" })]);
    const editado = csv.replace(";100;", ";200;");
    const { rows } = parseTableToCanonical(editado);

    expect(rows[0]["ID"]).toBe("row_2_100");
    expect(rows[0]["ID Bling"]).toBe("99887");
    expect(rows[0]["Código SKU"]).toBe("200");
    expect(normalizeSpreadsheetRow(rows[0]).RowId).toBe("row_2_100");
  });

  it("planilha sem coluna ID cai no RowId derivado de linha+SKU (comportamento antigo)", () => {
    const row = emptyCanonicalRow();
    row["Código SKU"] = "100";
    expect(normalizeSpreadsheetRow({ ...row, LinhaPlanilha: 2 }).RowId).toBe("row_2_100");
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
