import { describe, expect, it } from "vitest";
import { clearSelection, parseClipboard, pasteSelection, selectionBounds, selectionToTsv } from "@/lib/spreadsheet-selection";
import { type SheetRow, parseTableToCanonical, rowsToTsv } from "@/lib/spreadsheet-grid";

const columns = ["Código SKU", "Nome", "GTIN"];
const selection = { anchor: { row: 1, col: 1 }, focus: { row: 0, col: 0 } };

describe("intervalos da importação", () => {
  it("normaliza seleções em ambas as direções", () => {
    expect(selectionBounds(selection)).toEqual({ top: 0, bottom: 1, left: 0, right: 1 });
  });
  it("copia sem cabeçalho e preserva zeros, espaços, acentos, aspas e multilinha", () => {
    const rows = [{ "Código SKU": "0001", Nome: ' Peça\t"azul"\nNova ' }, { "Código SKU": "", Nome: "" }];
    const text = selectionToTsv(rows, columns, selection);
    expect(parseClipboard(text)).toEqual([["0001", ' Peça\t"azul"\nNova '], ["", ""]]);
  });
  it("preserva linhas inteiras vazias, ignorando apenas terminador externo", () => {
    expect(parseClipboard("A\tB\r\n\t\r\nC\tD\r\n")).toEqual([["A", "B"], ["", ""], ["C", "D"]]);
    expect(parseClipboard("\t\n\t")).toEqual([["", ""], ["", ""]]);
    expect(parseClipboard("\n")).toEqual([[""]]);
    expect(parseClipboard("\"a\r\nb\"\t\"\"\n")).toEqual([["a\r\nb", ""]]);
  });
  it("preenche o retângulo com um único valor sem alterar campos ocultos", () => {
    const rows: SheetRow[] = [{ "Código SKU": "a", Nome: "b", ID: "id1" }, { "Código SKU": "c", Nome: "d" }];
    const result = pasteSelection(rows, columns, selection, [["0002"]]);
    expect(result.rows).toEqual([{ "Código SKU": "0002", Nome: "0002", ID: "id1" }, { "Código SKU": "0002", Nome: "0002" }]);
    expect(rows[0]["Código SKU"]).toBe("a");
  });
  it("cola da célula ativa, expande linhas e destaca o bloco", () => {
    const cell = { row: 0, col: 1 };
    const result = pasteSelection([{ "Código SKU": "0001" }], columns, { anchor: cell, focus: cell }, [["Peça", "000002"], ["Outra", ""]]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ "Código SKU": "0001", Nome: "Peça", GTIN: "000002" });
    expect(result.selection).toEqual({ anchor: cell, focus: { row: 1, col: 2 } });
  });
  it("recusa todo o bloco quando excede as colunas", () => {
    const cell = { row: 0, col: 2 };
    expect(() => pasteSelection([], columns, { anchor: cell, focus: cell }, [["a", "b"]])).toThrow(/coluna/i);
  });
  it("limpa somente o retângulo selecionado", () => {
    const rows: SheetRow[] = [{ "Código SKU": "0001", Nome: "a", GTIN: "0002", ID: "i" }, { "Código SKU": "0003", Nome: "b" }];
    expect(clearSelection(rows, columns, selection)).toEqual([{ "Código SKU": "", Nome: "", GTIN: "0002", ID: "i" }, { "Código SKU": "", Nome: "" }]);
  });
  it("mantém a última linha vazia ao copiar uma única coluna", () => {
    const range = { anchor: { row: 0, col: 0 }, focus: { row: 2, col: 0 } };
    const text = selectionToTsv([{ "Código SKU": "0001" }, { "Código SKU": "" }, { "Código SKU": "" }], columns, range);
    expect(parseClipboard(text)).toEqual([["0001"], [""], [""]]);
  });
  it("alternar para texto não elimina tabs e quebras dentro das células", () => {
    const rows = [{ "Código SKU": "0001", "Nome do Produto": ' Peça\t"azul"\nNova ' }];
    expect(parseTableToCanonical(rowsToTsv(rows, ["Código SKU", "Nome do Produto"])).rows[0]["Nome do Produto"]).toBe('Peça\t"azul"\nNova');
  });
});
