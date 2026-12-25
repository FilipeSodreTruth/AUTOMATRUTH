type FamilyRow = {
  id: string; sku: string; parentSku: string; relationType: string;
  title: string; originalName?: string; blingAttributes?: string;
};

export type SheetFamily<T> = { root: T; children: T[]; orphan: boolean };

const searchable = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

export function groupSheetFamilies<T extends FamilyRow>(rows: T[], query = ""): SheetFamily<T>[] {
  const parents = new Map<string, T[]>();
  for (const row of rows) {
    if (row.relationType === "parent" && row.sku.trim()) parents.set(row.sku.trim(), [...(parents.get(row.sku.trim()) ?? []), row]);
  }
  const rootFor = (row: T): T => row.relationType === "variation" && parents.get(row.parentSku.trim())?.length === 1
    ? parents.get(row.parentSku.trim())![0] : row;
  const groups = new Map<string, SheetFamily<T>>();
  for (const row of rows) {
    const root = rootFor(row);
    if (!groups.has(root.id)) groups.set(root.id, { root, children: [], orphan: root.relationType === "variation" });
    if (root.id !== row.id) groups.get(root.id)!.children.push(row);
  }
  const needle = searchable(query.trim());
  const matches = (row: T) => searchable([row.title, row.originalName, row.sku, row.parentSku, row.blingAttributes].join(" ")).includes(needle);
  const section = (group: SheetFamily<T>) => group.root.relationType === "parent" ? 0 : group.orphan ? 2 : 1;
  return [...groups.values()].sort((a, b) => section(a) - section(b)).flatMap(group => {
    // Ordem numerica natural: 33, 34... e P/1, P/2, P/10.
    const children = [...group.children].sort((a, b) => a.sku.localeCompare(b.sku, "pt-BR", { numeric: true }));
    if (!needle || matches(group.root)) return [{ ...group, children }];
    const filtered = children.filter(matches);
    return filtered.length ? [{ ...group, children: filtered }] : [];
  });
}
