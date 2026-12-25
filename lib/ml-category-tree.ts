import { meliFetchCached } from "@/lib/meli-client";
import { CategoryLookupError, type MlCategoryPathEntry } from "@/lib/ml-pricing-category";

export type CategoryBranch = {
  path: MlCategoryPathEntry[];
  children: MlCategoryPathEntry[];
  selectable: boolean;
};

export const categoryIdPattern = /^MLB\d{1,12}$/;

function entries(data: unknown): MlCategoryPathEntry[] {
  if (!Array.isArray(data)) throw new CategoryLookupError(502);
  return data.map(node => {
    if (typeof node?.id !== "string" || !categoryIdPattern.test(node.id) ||
      typeof node.name !== "string" || !node.name.trim()) {
      throw new CategoryLookupError(502);
    }
    return { id: node.id, name: node.name.trim() };
  });
}

export async function readMlCategoryBranch(parent: string | null): Promise<CategoryBranch> {
  if (parent !== null && !categoryIdPattern.test(parent)) throw new CategoryLookupError(400);
  const resource = parent ? "/categories/" + parent : "/sites/MLB/categories";
  const { ok, status, body } = await meliFetchCached(resource, { signal: AbortSignal.timeout(12000) });
  if (!ok) throw new CategoryLookupError(status);

  const path = parent ? entries(body?.path_from_root) : [];
  const children = entries(parent ? body?.children_categories : body);
  if (parent && (body.id !== parent || path.at(-1)?.id !== parent)) throw new CategoryLookupError(502);
  if (!parent && !children.length) throw new CategoryLookupError(502);

  const selectable = !!parent && !children.length && body.settings?.listing_allowed === true &&
    (!body.settings.status || body.settings.status === "enabled");
  return { path, children: children.sort((a,b) => a.name.localeCompare(b.name,"pt-BR")), selectable };
}
