import { meliFetch } from "@/lib/meli-client";

export type MlPricingCategoryStatus =
  | "confirmed_listing"
  | "confirmed_catalog"
  | "confirmed_manual"
  | "suggested"
  | "missing";

export type MlCategoryPathEntry = {
  id: string;
  name: string;
};

export type MlCategorySuggestion = {
  categoryId: string;
  categoryName: string;
  categoryPath: MlCategoryPathEntry[];
  domainId: string | null;
  domainName: string | null;
};

// Categoria que o operador ja confirmou na mao pra ESTE produto, numa rodada
// anterior. Vem antes de tudo na resolucao: e a unica fonte que e decisao
// humana explicita sobre a categoria, e sem ela cada rodada nova jogava a
// confirmacao fora e voltava pro palpite pelo nome.
export type PreviouslyConfirmedMlCategory = {
  categoryId: string;
  categoryName: string | null;
  categoryPath: string | null;
  categorySuggestions: string | null;
  categoryConfirmedAt: Date | null;
};

export type ConfirmedMlCandidate = {
  mlItemId: string | null;
  mlProductId: string | null;
};

export type ResolvedMlPricingCategory = {
  categoryId: string | null;
  categoryName: string | null;
  categoryPath: MlCategoryPathEntry[];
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

function safeJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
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
      categoryPath: parseCategoryPath(candidate.categoryPath),
      domainId: trimmedString(candidate.domainId),
      domainName: trimmedString(candidate.domainName),
    });

    if (suggestions.length === 3) break;
  }

  return suggestions;
}

function parseCategoryPath(value: unknown): MlCategoryPathEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): MlCategoryPathEntry[] => {
    if (!entry || typeof entry !== "object") return [];
    const id = trimmedString((entry as Record<string, unknown>).id);
    const name = trimmedString((entry as Record<string, unknown>).name);
    return id && name ? [{ id, name }] : [];
  });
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

// Cache em memoria por request-batch: varios produtos da mesma rodada
// costumam cair na mesma categoria, e o caminho raiz->folha nao muda em
// segundos - evita repetir a mesma chamada /categories/{id}.
const categoryDetailCache = new Map<
  string,
  Promise<{ name: string | null; path: MlCategoryPathEntry[] }>
>();

async function fetchCategoryDetail(
  categoryId: string
): Promise<{ name: string | null; path: MlCategoryPathEntry[] }> {
  const cached = categoryDetailCache.get(categoryId);
  if (cached) return cached;

  const promise = (async () => {
    const category = await fetchOfficialBody(
      `/categories/${encodeURIComponent(categoryId)}`,
      {}
    );
    if (!category || typeof category !== "object") {
      return { name: null, path: [] };
    }
    const body = category as Record<string, unknown>;
    return {
      name: trimmedString(body.name),
      path: parseCategoryPath(body.path_from_root),
    };
  })();

  categoryDetailCache.set(categoryId, promise);
  return promise;
}

async function resolveOfficialCategory(
  source: OfficialCategorySource
): Promise<{
  categoryId: string;
  categoryName: string | null;
  categoryPath: MlCategoryPathEntry[];
} | null> {
  const categoryId = trimmedString(source.category_id);
  if (!categoryId || !/^MLB\d+$/.test(categoryId)) return null;

  const detail = await fetchCategoryDetail(categoryId);
  const suppliedName = trimmedString(source.category_name);
  return {
    categoryId,
    categoryName: detail.name ?? suppliedName,
    categoryPath: detail.path,
  };
}

function confirmedResolution(category: {
  categoryId: string;
  categoryName: string | null;
  categoryPath: MlCategoryPathEntry[];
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
  previouslyConfirmed?: PreviouslyConfirmedMlCategory | null;
}): Promise<ResolvedMlPricingCategory> {
  const previous = input.previouslyConfirmed;
  if (previous?.categoryId) {
    return {
      categoryId: previous.categoryId,
      categoryName: previous.categoryName,
      categoryPath: parseCategoryPath(safeJson(previous.categoryPath)),
      categoryStatus: "confirmed_manual",
      categorySuggestions: parseMlCategorySuggestions(previous.categorySuggestions),
      categoryConfirmedAt: previous.categoryConfirmedAt
    };
  }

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

  const suggestions = await searchMlCategorySuggestions(input.productName);

  if (suggestions.length > 0) {
    return {
      categoryId: suggestions[0].categoryId,
      categoryName: suggestions[0].categoryName || null,
      categoryPath: suggestions[0].categoryPath,
      categoryStatus: "suggested",
      categorySuggestions: suggestions,
      categoryConfirmedAt: null,
    };
  }

  return {
    categoryId: null,
    categoryName: null,
    categoryPath: [],
    categoryStatus: "missing",
    categorySuggestions: [],
    categoryConfirmedAt: null,
  };
}

// Busca categorias oficiais por texto livre (nome do produto OU termo digitado
// a mao pelo operador) - usada tanto na resolucao automatica quanto na busca
// manual de categoria na revisao de precos (equivalente ao seletor de
// categoria do Bling na exportacao pro Mercado Livre).
export async function searchMlCategorySuggestions(
  query: string,
  limit = 3
): Promise<MlCategorySuggestion[]> {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) return [];

  const predicted = await fetchOfficialBody(
    "/sites/MLB/domain_discovery/search",
    { query: { q: trimmedQuery, limit } }
  );
  if (!Array.isArray(predicted)) return [];

  const candidates = predicted.flatMap((entry) => {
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
  }).slice(0, limit);

  return Promise.all(candidates.map(async (candidate) => {
    const detail = await fetchCategoryDetail(candidate.categoryId);
    return {
      ...candidate,
      categoryName: detail.name ?? candidate.categoryName,
      categoryPath: detail.path,
    };
  }));
}
