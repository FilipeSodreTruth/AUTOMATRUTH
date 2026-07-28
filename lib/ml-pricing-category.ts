export type MlPricingCategoryStatus =
  | "confirmed_listing"
  | "confirmed_catalog"
  | "confirmed_manual"
  | "suggested"
  | "missing";

export type MlCategorySuggestion = {
  categoryId: string;
  categoryName: string;
  domainId: string | null;
  domainName: string | null;
};

const CONFIRMED = new Set([
  "confirmed_listing",
  "confirmed_catalog",
  "confirmed_manual",
]);

export function isConfirmedMlPricingCategory(
  status: string | null | undefined
): boolean {
  return typeof status === "string" && CONFIRMED.has(status);
}

function trimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

export function parseMlCategorySuggestions(
  value: string | null | undefined
): MlCategorySuggestion[] {
  if (!value) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  const suggestions: MlCategorySuggestion[] = [];
  const seen = new Set<string>();

  for (const entry of parsed) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;

    const candidate = entry as Record<string, unknown>;
    const categoryId = trimmedString(candidate.categoryId);
    if (!categoryId || !/^MLB\d+$/.test(categoryId) || seen.has(categoryId)) {
      continue;
    }

    seen.add(categoryId);
    suggestions.push({
      categoryId,
      categoryName: trimmedString(candidate.categoryName) ?? "",
      domainId: trimmedString(candidate.domainId),
      domainName: trimmedString(candidate.domainName),
    });

    if (suggestions.length === 3) break;
  }

  return suggestions;
}
