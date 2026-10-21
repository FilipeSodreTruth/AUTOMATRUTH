import { describe, expect, it } from "vitest";
import { planSheetSync, type SyncProduct } from "@/lib/sheet-sync-plan";

const product = (id: string, sku: string, relationType = "simple", parentSku: string | null = null): SyncProduct => ({
  id, rowId: `row-${id}`, blingProductId: null, sku, relationType, parentSku,
  cost: 10, rawSpreadsheetData: null
});
const parent = product("p", "PAI-1", "parent");
const child = product("v", "VAR-1", "variation", "PAI-1");
const other = product("p2", "OUTRO", "parent");
const row = (p: SyncProduct, sku: string, parentSku?: string) => ({
  ID: p.rowId, "Código SKU": sku, ...(parentSku === undefined ? {} : { "SKU do pai": parentSku })
});
const find = (plan: ReturnType<typeof planSheetSync>, id: string) => plan.updates.find(u => u.product.id === id)!;

describe("planejamento de SKUs e vinculos da planilha", () => {
  it.each([false, true])("renomeia pai e filha sem perder vinculo, filha primeiro=%s", reverse => {
    const rows = [row(parent, "NOVO-PAI"), row(child, "NOVA-VAR", "PAI-1")];
    const plan = planSheetSync([parent, child], reverse ? rows.reverse() : rows);
    expect(find(plan, "p")).toMatchObject({ sku: "NOVO-PAI" });
    expect(find(plan, "v")).toMatchObject({ sku: "NOVA-VAR", parentSku: "NOVO-PAI" });
    expect(plan.creates).toEqual([]);
  });

  it("atualiza o vinculo de filhas ausentes do arquivo", () => {
    const plan = planSheetSync([parent, child], [row(parent, "NOVO")]);
    expect(find(plan, "v")).toMatchObject({ sku: "VAR-1", parentSku: "NOVO", rowIndex: null });
  });

  it.each([undefined, "", "PAI-1"])("pai %s preserva o vinculo e acompanha renomeacao", value => {
    const plan = planSheetSync([parent, child], [row(child, "NOVA", value), row(parent, "NOVO")]);
    expect(find(plan, "v").parentSku).toBe("NOVO");
  });

  it("a reassociacao explicita prevalece sobre a cascata e preserva o novo SKU", () => {
    const plan = planSheetSync([parent, child, other], [row(child, "VAR-2", "OUTRO"), row(parent, "NOVO")]);
    expect(find(plan, "v")).toMatchObject({ sku: "VAR-2", parentSku: "OUTRO" });
  });

  it("resolve o codigo antigo de outro pai que foi renomeado no mesmo arquivo", () => {
    const plan = planSheetSync([parent, child, other], [row(child, "VAR-2", "OUTRO"), row(other, "DESTINO")]);
    expect(find(plan, "v").parentSku).toBe("DESTINO");
  });

  it("troca codigos de dois pais sem mover filhas entre as familias", () => {
    const child2 = product("v2", "FILHA-2", "variation", "OUTRO");
    const plan = planSheetSync([parent, child, other, child2], [row(parent, "OUTRO"), row(other, "PAI-1")]);
    expect(find(plan, "v").parentSku).toBe("OUTRO");
    expect(find(plan, "v2").parentSku).toBe("PAI-1");
  });

  it("permite trocar SKUs de variacoes por identidade", () => {
    const child2 = product("v2", "VAR-2", "variation", "PAI-1");
    const plan = planSheetSync([parent, child, child2], [row(child, "VAR-2"), row(child2, "VAR-1")]);
    expect(find(plan, "v").sku).toBe("VAR-2");
    expect(find(plan, "v2").sku).toBe("VAR-1");
  });

  it("sem ID reconhece SKU atual; ID Bling permite renomear", () => {
    const plan = planSheetSync([{ ...parent, blingProductId: "77" }, child], [
      { "ID Bling": "77", "Código SKU": "NOVO" }, { "Código SKU": "VAR-1" }
    ]);
    expect(find(plan, "p").sku).toBe("NOVO");
    expect(find(plan, "v").parentSku).toBe("NOVO");
  });

  it.each([
    ["ID desconhecido", [{ ID: "de-outro-projeto", "Código SKU": "VAR-1" }]],
    ["identidade repetida", [row(child, "NOVA"), row(child, "OUTRA")]],
    ["SKU vazio", [row(child, "")]],
    ["SKU duplicado", [row(child, "OUTRO")]],
    ["pai inexistente", [row(child, "VAR-1", "INEXISTENTE")]],
    ["vinculo consigo mesmo", [row(child, "VAR-1", "VAR-1")]],
    ["pai sem tipo principal", [row(child, "VAR-1", "SIMPLES")]],
    ["vinculo em produto simples", [{ ID: "row-s", "Código SKU": "SIMPLES", "SKU do pai": "PAI-1" }]],
  ] as const)("recusa %s antes de produzir escritas", (_label, rows) => {
    expect(() => planSheetSync([parent, child, other, product("s", "SIMPLES")], [...rows])).toThrow();
  });

  it("recusa ID e ID Bling que identificam produtos distintos", () => {
    expect(() => planSheetSync([{ ...parent, blingProductId: "77" }, { ...child, blingProductId: "88" }], [
      { ...row(parent, "NOVO"), "ID Bling": "88" }
    ])).toThrow(/identificadores/i);
  });

  it("nao escolhe arbitrariamente um SKU duplicado sem identidade", () => {
    expect(() => planSheetSync([parent, product("p2", "PAI-1", "parent")], [{ "Código SKU": "PAI-1" }])).toThrow(/duplicado|amb[ií]guo/i);
  });

  it("duplicidades e orfaos legados sem relacao com a alteracao nao bloqueiam", () => {
    const plan = planSheetSync([parent, child, product("x", "DUP"), product("y", "DUP"), product("z", "ORFA", "variation", "PERDIDO")], [row(child, "NOVA")]);
    expect(plan.updates).toHaveLength(1);
  });

  it("linha sem identidade nem SKU existente segue para importacao nova", () => {
    const plan = planSheetSync([parent, child], [{ "Código SKU": "NOVO", "Tipo de Produto": "Simples" }]);
    expect(plan.updates).toEqual([]);
    expect(plan.creates).toEqual([{ rowIndex: 0, sku: "NOVO", parentSku: null }]);
  });

  it("planilha legada com hifen continua reconhecendo o SKU normalizado existente", () => {
    const plan = planSheetSync([product("old", "ABC1")], [{ "Código SKU": "ABC-1" }]);
    expect(plan.creates).toEqual([]);
    expect(find(plan, "old").sku).toBe("ABC1");
  });

  it("planeja nova variacao para o codigo final exato do pai renomeado", () => {
    const plan = planSheetSync([parent], [
      row(parent, "NOVO-PAI"),
      { "Tipo de Produto": "Variação", "Código SKU": "NOVA-FILHA", "SKU do pai": "PAI-1" }
    ]);
    expect(plan.creates).toEqual([{ rowIndex: 1, sku: "NOVA-FILHA", parentSku: "NOVO-PAI" }]);
  });

  it("uma linha nova nao pode reutilizar o SKU final de uma renomeacao", () => {
    expect(() => planSheetSync([parent], [row(parent, "NOVO"), { "Código SKU": "NOVO" }])).toThrow(/duplicado/i);
  });
});
