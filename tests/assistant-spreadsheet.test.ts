import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import {
  parseAssistantSpreadsheet,
  mapAssistantSheet,
} from "../lib/assistant/spreadsheet";
describe("spreadsheet", () => {
  it("handles BOM quoted separators CRLF and leading zeros", async () => {
    const s = await parseAssistantSpreadsheet(
      Buffer.from(
        '\ufeffSKU;GTIN;Nome\r\n001a;7891234567895;"Nome; com ""aspas"""\r\n',
      ),
      "a.csv",
    );
    expect(
      mapAssistantSheet(s.sheets[0], { sku: 0, gtin: 1, name: 2 }),
    ).toEqual([
      { row: 2, sku: "001a", gtin: "7891234567895", name: 'Nome; com "aspas"' },
    ]);
  });
  it("handles commas quoted newlines and mapping validation", async () => {
    const s = await parseAssistantSpreadsheet(
      Buffer.from('SKU,Nome\na,"line\nnext"'),
      "a.csv",
    );
    expect(s.sheets[0].rows[0]).toEqual(["a", "line\nnext"]);
    expect(() => mapAssistantSheet(s.sheets[0], { name: 1 })).toThrow();
    expect(() => mapAssistantSheet(s.sheets[0], { sku: 10 })).toThrow();
  });
  it("rejects formulas and suspect numeric identifiers", async () => {
    const w = new ExcelJS.Workbook();
    const s = w.addWorksheet("A");
    s.addRow(["SKU"]);
    s.addRow([{ formula: "1+1", result: 2 }]);
    await expect(
      parseAssistantSpreadsheet(
        Buffer.from(await w.xlsx.writeBuffer()),
        "a.xlsx",
      ),
    ).rejects.toThrow(/fórmula/i);
    expect(() =>
      mapAssistantSheet(
        { name: "A", headers: ["SKU"], rows: [["1.23E+15"]], rowNumbers: [2] },
        { sku: 0 },
      ),
    ).toThrow();
  });
  it("rejects numeric XLSX identifiers whose precision may have been lost", async () => {
    const w = new ExcelJS.Workbook();
    const sh = w.addWorksheet("A");
    sh.addRow(["SKU"]);
    sh.addRow([1234567890123456]);
    const parsed = await parseAssistantSpreadsheet(
      Buffer.from(await w.xlsx.writeBuffer()),
      "a.xlsx",
    );
    expect(() => mapAssistantSheet(parsed.sheets[0], { sku: 0 })).toThrow();
  });
  it("preserves physical row starts for multiline CSV", async () => {
    const parsed = await parseAssistantSpreadsheet(
      Buffer.from('SKU,Nome\na,"two\nlines"\nb,last'),
      "a.csv",
    );
    expect(parsed.sheets[0].rowNumbers).toEqual([2, 4]);
  });
  it("enforces total rows and populated cells across sheets", async () => {
    const w = new ExcelJS.Workbook();
    for (const name of ["A", "B"]) {
      const sh = w.addWorksheet(name);
      sh.addRow(["SKU"]);
      for (let i = 0; i < 1001; i++) sh.addRow(["x"]);
    }
    await expect(
      parseAssistantSpreadsheet(
        Buffer.from(await w.xlsx.writeBuffer()),
        "a.xlsx",
      ),
    ).rejects.toThrow(/limite/i);
    const rows = [
      "SKU," + Array(99).fill("x").join(","),
      ...Array(501).fill(Array(100).fill("a").join(",")),
    ];
    await expect(
      parseAssistantSpreadsheet(Buffer.from(rows.join("\n")), "a.csv"),
    ).rejects.toThrow(/limite/i);
  });
  it("retains numeric cell provenance for zero-formatted identifiers", async () => {
    const w = new ExcelJS.Workbook();
    const sh = w.addWorksheet("A");
    sh.addRow(["SKU"]);
    sh.addRow([123]);
    sh.getCell("A2").numFmt = "000000";
    const parsed = await parseAssistantSpreadsheet(
      Buffer.from(await w.xlsx.writeBuffer()),
      "a.xlsx",
    );
    expect(() =>
      mapAssistantSheet(JSON.parse(JSON.stringify(parsed.sheets[0])), {
        sku: 0,
      }),
    ).toThrow(/numérico/i);
  });
  it.each(["789.1234567895", "789 1234567895", "789-1234567895"])(
    "maps GTIN presentation separators preserving original %s",
    (gtin) => {
      expect(
        mapAssistantSheet(
          { name: "CSV", headers: ["GTIN"], rows: [[gtin]], rowNumbers: [2] },
          { gtin: 0 },
        )[0].gtin,
      ).toBe(gtin);
    },
  );
  it("rejects forged EOCD counts before JSZip can expand hidden entries", async () => {
    const w = new ExcelJS.Workbook();
    w.addWorksheet("A").addRow(["SKU"]);
    const z = await JSZip.loadAsync(Buffer.from(await w.xlsx.writeBuffer()));
    z.file("oversized.txt", "a".repeat(21 * 1024 * 1024));
    const buffer = await z.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
    });
    const end = buffer.length - 22;
    buffer.writeUInt16LE(0, end + 8);
    buffer.writeUInt16LE(0, end + 10);
    await expect(parseAssistantSpreadsheet(buffer, "a.xlsx")).rejects.toThrow();
  });
  it("bounds raw size and actual zip expansion and forbids macros", async () => {
    await expect(
      parseAssistantSpreadsheet(Buffer.alloc(5 * 1024 * 1024 + 1), "a.csv"),
    ).rejects.toThrow(/limite/i);
    const z = new JSZip();
    z.file("xl/worksheets/sheet1.xml", "a".repeat(21 * 1024 * 1024));
    await expect(
      parseAssistantSpreadsheet(
        await z.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }),
        "a.xlsx",
      ),
    ).rejects.toThrow(/limite/i);
    await expect(
      parseAssistantSpreadsheet(Buffer.from("x"), "a.xlsm"),
    ).rejects.toThrow();
  });
});
