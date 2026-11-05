import { expect, it } from "vitest";
import { groupSheetFamilies } from "@/lib/product-sheet-families";

const parent = { id: "p", sku: "PAI", parentSku: "", relationType: "parent", title: "Sapato", originalName: "Sapato original" };
const child = { id: "c", sku: "FILHO", parentSku: "PAI", relationType: "variation", title: "Sapato branco", originalName: "Branco 33" };
const simple = { id: "s", sku: "SIMPLES", parentSku: "", relationType: "simple", title: "Luva", originalName: "Luva" };

it("agrupa o principal antes dos filhos independentemente da ordem original", () => {
  const groups = groupSheetFamilies([child, simple, parent]);
  expect(groups.map(g => [g.root.id, g.children.map(c => c.id)])).toEqual([["p", ["c"]], ["s", []]]);
});

it("busca por filho mantém principal como contexto e busca pelo pai inclui a família", () => {
  expect(groupSheetFamilies([child, parent, simple], "FILHO")[0].root.id).toBe("p");
  expect(groupSheetFamilies([child, parent, simple], "original")[0].children).toEqual([child]);
  expect(groupSheetFamilies([child, parent], "inexistente")).toEqual([]);
});

it("não esconde variações órfãs ou liga pai com SKU duplicado por suposição", () => {
  expect(groupSheetFamilies([child])[0].orphan).toBe(true);
  const groups = groupSheetFamilies([child, parent, { ...parent, id: "p2" }]);
  expect(groups.find(g => g.root.id === "c")?.orphan).toBe(true);
});

it("mantém famílias juntas antes da seção de simples", () => {
  const anotherParent = { ...parent, id: "p2", sku: "PAI-2" };
  const groups = groupSheetFamilies([simple, child, anotherParent, parent]);
  expect(groups.map(g => g.root.id)).toEqual(["p", "p2", "s"]);
});
