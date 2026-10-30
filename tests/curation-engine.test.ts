import { describe, it, expect } from "vitest";
import { normalizeSpreadsheetRow, resolveMlLookupToImportPayload, buildPersistenceFromResolvedPayload } from "@/lib/curation-engine";

it("sincronizacao preserva SKU e SKU pai com hifen ate a persistencia de uma variacao nova", () => {
  const row = { "Tipo de Produto": "Variação", "Código SKU": "NOVA-FILHA", "SKU do pai": "NOVO-PAI", "Nome do Produto": "Variacao", RowId: "nova-identidade" };
  const payload = resolveMlLookupToImportPayload(row, {}, { preserveSkus: true });
  const { productData } = buildPersistenceFromResolvedPayload(payload);
  expect(productData).toMatchObject({ rowId: "nova-identidade", sku: "NOVA-FILHA", parentSku: "NOVO-PAI" });
  expect(normalizeSpreadsheetRow(row).Codigo).toBe("NOVAFILHA");
});

describe("normalizeSpreadsheetRow - Custo", () => {
  it("le a coluna Custo da planilha", () => {
    const row = normalizeSpreadsheetRow({ Nome: "Produto X", Custo: "12,90" });
    expect(row.Custo).toBe("12,90");
  });

  it("aceita os aliases custo (minusculo) e 'Custo (R$)'", () => {
    expect(normalizeSpreadsheetRow({ Nome: "X", custo: "5,00" }).Custo).toBe("5,00");
    expect(normalizeSpreadsheetRow({ Nome: "X", "Custo (R$)": "7,00" }).Custo).toBe("7,00");
  });

  it("sem coluna de custo, fica string vazia", () => {
    expect(normalizeSpreadsheetRow({ Nome: "X" }).Custo).toBe("");
  });
});
