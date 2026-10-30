import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDelimited, parseTableToCanonical } from "@/lib/spreadsheet-grid";
import { validateSpreadsheetColumns } from "@/lib/spreadsheet";
import { normalizeSpreadsheetRow, resolveMlLookupToImportPayload, buildPersistenceFromResolvedPayload } from "@/lib/curation-engine";
import { validarRelacoes } from "@/lib/relation-type";

const template = () => readFileSync(resolve(process.cwd(), "public/modelos/planilha-exemplo-produtos.csv"), "utf8");

describe("modelo para importar produtos novos", () => {
  it("fornece as colunas atuais, custo preenchivel e SKU pai junto do SKU", () => {
    const text = template().replace(/^\uFEFF/, "");
    const [headers] = parseDelimited(text, ";");
    expect(validateSpreadsheetColumns(headers)).toEqual([]);
    expect(headers.slice(0, 3)).toEqual(["Tipo de Produto", "Código SKU", "SKU do pai"]);
    expect(headers).toContain("Custo");
    expect(headers).not.toContain("ID");
    expect(headers).not.toContain("ID Bling");
  });

  it("o custo preenchido no modelo chega ao cadastro real de cada produto", () => {
    const { rows, unmapped } = parseTableToCanonical(template());
    expect(rows.length).toBeGreaterThan(0);
    expect(unmapped).toEqual([]);
    const edited = { ...rows[0], Custo: "57,80" };
    const { productData } = buildPersistenceFromResolvedPayload(resolveMlLookupToImportPayload(edited, {}));
    expect(productData.cost).toBe(57.8);
    for (const row of rows) {
      expect(String(row.Custo).trim()).not.toBe("");
    }
  });

  it("inclui exemplos simples, principais e variacoes com pais validos", () => {
    const { rows } = parseTableToCanonical(template());
    const normalized = rows.map((row, index) => normalizeSpreadsheetRow(row, index));
    expect(new Set(normalized.map(row => row.RelationType))).toEqual(new Set(["parent", "variation", "simple"]));
    expect(validarRelacoes(normalized.map((row, index) => ({ linha: index + 2, sku: row.Codigo, tipo: row.RelationType, parentSku: row.ParentSku })))).toEqual([]);
    const parents = new Set(normalized.filter(row => row.RelationType === "parent").map(row => row.Codigo));
    for (const row of normalized.filter(row => row.RelationType === "variation")) expect(parents.has(row.ParentSku)).toBe(true);
  });
});
