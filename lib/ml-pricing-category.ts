import { meliFetch } from "@/lib/meli-client";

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

export type ConfirmedMlCandidate = {
  mlItemId: string | null;
  mlProductId: string | null;
};

export type ResolvedMlPricingCategory = {
  categoryId: string | null;
  categoryName: string | null;
  categoryStatus: MlPricingCategoryStatus;
  categorySuggestions: MlCategorySuggestion[];
  categoryConfirmedAt: Date | null;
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

type OfficialCategorySource = {
  category_id?: unknown;
  category_name?: unknown;
};

async function fetchOfficialBody(
  path: string,
  options: Record<string, unknown>
): Promise<unknown> {
  try {
    const response = await meliFetch(path, options);
    return response.ok ? response.body : null;
  } catch {
    return null;
  }
}

async function resolveOfficialCategory(
  source: OfficialCategorySource
): Promise<{ categoryId: string; categoryName: string | null } | null> {
  const categoryId = trimmedString(source.category_id);
  if (!categoryId || !/^MLB\d+$/.test(categoryId)) return null;

  const suppliedName = trimmedString(source.category_name);
  if (suppliedName) return { categoryId, categoryName: suppliedName };

  const category = await fetchOfficialBody(
    `/categories/${encodeURIComponent(categoryId)}`,
    {}
  );
  const categoryName = category && typeof category === "object"
    ? trimmedString((category as Record<string, unknown>).name)
    : null;
  return { categoryId, categoryName };
}

function confirmedResolution(category: {
  categoryId: string;
  categoryName: string | null;
}, categoryStatus: "confirmed_listing" | "confirmed_catalog"): ResolvedMlPricingCategory {
  return {
    ...category,
    categoryStatus,
    categorySuggestions: [],
    categoryConfirmedAt: new Date(),
  };
}

export async function resolveMlPricingCategory(input: {
  productName: string;
  gtin: string | null;
  confirmedCandidate: ConfirmedMlCandidate | null;
}): Promise<ResolvedMlPricingCategory> {
  const mlItemId = trimmedString(input.confirmedCandidate?.mlItemId);
  if (mlItemId) {
    const item = await fetchOfficialBody(
      `/items/${encodeURIComponent(mlItemId)}`,
      {}
    );
    if (item && typeof item === "object") {
      const category = await resolveOfficialCategory(
        item as OfficialCategorySource
      );
      if (category) return confirmedResolution(category, "confirmed_listing");
    }
  }

  const mlProductId = trimmedString(input.confirmedCandidate?.mlProductId);
  if (mlProductId) {
    const product = await fetchOfficialBody(
      `/products/${encodeURIComponent(mlProductId)}`,
      {}
    );
    if (product && typeof product === "object") {
      const category = await resolveOfficialCategory(
        product as OfficialCategorySource
      );
      if (category) return confirmedResolution(category, "confirmed_listing");
    }
  }

  const gtin = trimmedString(input.gtin);
  if (gtin) {
    const search = await fetchOfficialBody("/products/search", {
      query: {
        status: "active",
        site_id: "MLB",
        product_identifier: gtin,
      },
    });
    const results = search && typeof search === "object"
      ? (search as { results?: unknown }).results
      : null;
    if (Array.isArray(results) && results[0] && typeof results[0] === "object") {
      const category = await resolveOfficialCategory(
        results[0] as OfficialCategorySource
      );
      if (category) return confirmedResolution(category, "confirmed_catalog");
    }
  }

  const predicted = await fetchOfficialBody(
    "/sites/MLB/domain_discovery/search",
    { query: { q: input.productName, limit: 3 } }
  );
  const suggestions = Array.isArray(predicted)
    ? predicted.flatMap((entry): MlCategorySuggestion[] => {
        if (!entry || typeof entry !== "object") return [];
        const source = entry as Record<string, unknown>;
        const categoryId = trimmedString(source.category_id);
        if (!categoryId || !/^MLB\d+$/.test(categoryId)) return [];
        return [{
          categoryId,
          categoryName: trimmedString(source.category_name) ?? "",
          domainId: trimmedString(source.domain_id),
          domainName: trimmedString(source.domain_name),
        }];
      }).slice(0, 3)
    : [];

  if (suggestions.length > 0) {
    return {
      categoryId: suggestions[0].categoryId,
      categoryName: suggestions[0].categoryName || null,
      categoryStatus: "suggested",
      categorySuggestions: suggestions,
      categoryConfirmedAt: null,
    };
  }

  return {
    categoryId: null,
    categoryName: null,
    categoryStatus: "missing",
    categorySuggestions: [],
    categoryConfirmedAt: null,
  };
}
