import type { CatalogProduct } from "./catalog";

export type { CatalogProduct } from "./catalog";

export type SampleSelection = CatalogProduct & {
  stratum: string;
  sampleReason: string;
  sampleOrder: number;
};

type Stratum = { key: string; products: CatalogProduct[]; target: number; quota: number };
type SelectedProduct = { product: CatalogProduct; reason: string };

function fnv1a(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function stratumKey(product: CatalogProduct): string {
  return JSON.stringify([product.brand, product.segment]);
}

function stratumLabel(product: CatalogProduct): string {
  return `${product.brand} | ${product.segment}`;
}

function buildStrata(products: CatalogProduct[], count: number, random: () => number): Stratum[] {
  const grouped = new Map<string, CatalogProduct[]>();
  for (const product of products) {
    const key = stratumKey(product);
    const group = grouped.get(key) ?? [];
    group.push(product);
    grouped.set(key, group);
  }

  const strata = [...grouped.entries()].map(([key, group]) => ({
    key,
    products: group,
    quota: (group.length / products.length) * count,
    target: Math.floor((group.length / products.length) * count)
  }));
  let remaining = count - strata.reduce((total, stratum) => total + stratum.target, 0);

  while (remaining > 0) {
    const highestRemainder = Math.max(...strata.map((stratum) => stratum.quota - stratum.target));
    const candidates = strata.filter((stratum) => stratum.quota - stratum.target === highestRemainder);
    candidates[Math.floor(random() * candidates.length)].target += 1;
    remaining -= 1;
  }
  return strata;
}

function qualifyingValues(products: CatalogProduct[], field: "brand" | "segment"): Set<string> {
  const counts = new Map<string, number>();
  for (const product of products) counts.set(product[field], (counts.get(product[field]) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count >= 5).map(([value]) => value));
}

function maximumMatching(products: CatalogProduct[], brands: Set<string>, segments: Set<string>): Map<string, string> {
  const adjacency = new Map<string, string[]>();
  for (const brand of [...brands].sort()) adjacency.set(brand, []);
  for (const product of products) {
    if (!brands.has(product.brand) || !segments.has(product.segment)) continue;
    const candidates = adjacency.get(product.brand)!;
    if (!candidates.includes(product.segment)) candidates.push(product.segment);
  }
  for (const segmentsForBrand of adjacency.values()) segmentsForBrand.sort();

  const segmentToBrand = new Map<string, string>();
  const findAugmentingPath = (brand: string, seen: Set<string>): boolean => {
    for (const segment of adjacency.get(brand) ?? []) {
      if (seen.has(segment)) continue;
      seen.add(segment);
      const matchedBrand = segmentToBrand.get(segment);
      if (matchedBrand === undefined || findAugmentingPath(matchedBrand, seen)) {
        segmentToBrand.set(segment, brand);
        return true;
      }
    }
    return false;
  };

  for (const brand of [...brands].sort()) findAugmentingPath(brand, new Set());
  return new Map([...segmentToBrand.entries()].map(([segment, brand]) => [brand, segment]));
}

function selectStratumProduct(
  candidates: CatalogProduct[],
  selected: Map<CatalogProduct, SelectedProduct>,
  random: () => number
): CatalogProduct {
  const available = candidates.filter((product) => !selected.has(product));
  if (available.length === 0) throw new RangeError("not enough unique catalog rows to fill sample");
  const selectedTypes = new Set(
    [...selected.values()]
      .filter(({ product }) => stratumKey(product) === stratumKey(available[0]))
      .map(({ product }) => product.garmentType)
  );
  const typeDiverse = available.filter((product) => !selectedTypes.has(product.garmentType));
  const pool = typeDiverse.length > 0 ? typeDiverse : available;
  return pool[Math.floor(random() * pool.length)];
}

function requiredCoverageCount(products: CatalogProduct[], brands: Set<string>, segments: Set<string>): number {
  return brands.size + segments.size - maximumMatching(products, brands, segments).size;
}

export function selectStratifiedSample(products: CatalogProduct[], count: number, seed: string): SampleSelection[] {
  if (!Number.isInteger(count) || count < 0) throw new RangeError("count must be a non-negative integer");
  if (count > products.length) throw new RangeError(`count ${count} exceeds catalog length ${products.length}`);

  const brands = qualifyingValues(products, "brand");
  const segments = qualifyingValues(products, "segment");
  const minimumCoverage = requiredCoverageCount(products, brands, segments);
  if (count < minimumCoverage) {
    throw new RangeError(
      `count cannot cover all qualifying brand/segment guarantees: required minimum ${minimumCoverage}, received ${count}`
    );
  }
  if (count === 0) return [];

  const random = mulberry32(fnv1a(seed));
  const strata = buildStrata(products, count, random);
  const selected = new Map<CatalogProduct, SelectedProduct>();
  const add = (candidates: CatalogProduct[], reason: string) => {
    const product = selectStratumProduct(candidates, selected, random);
    selected.set(product, { product, reason });
  };

  const matching = maximumMatching(products, brands, segments);
  for (const [brand, segment] of [...matching.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    add(products.filter((product) => product.brand === brand && product.segment === segment), "guaranteed brand and segment coverage");
  }
  for (const brand of [...brands].sort()) {
    if ([...selected.values()].some(({ product }) => product.brand === brand)) continue;
    add(products.filter((product) => product.brand === brand), "guaranteed brand coverage");
  }
  for (const segment of [...segments].sort()) {
    if ([...selected.values()].some(({ product }) => product.segment === segment)) continue;
    add(products.filter((product) => product.segment === segment), "guaranteed segment coverage");
  }

  while (selected.size < count) {
    const eligible = strata.filter((stratum) => stratum.products.some((product) => !selected.has(product)));
    const highestDeficit = Math.max(...eligible.map((stratum) => stratum.target - [...selected.values()].filter(({ product }) => stratumKey(product) === stratum.key).length));
    const candidates = eligible.filter((stratum) => {
      const selectedInStratum = [...selected.values()].filter(({ product }) => stratumKey(product) === stratum.key).length;
      return stratum.target - selectedInStratum === highestDeficit;
    });
    const stratum = candidates[Math.floor(random() * candidates.length)];
    add(stratum.products, "proportional stratum allocation");
  }

  return [...selected.values()].map(({ product, reason }, index) => ({
    ...product,
    stratum: stratumLabel(product),
    sampleReason: reason,
    sampleOrder: index + 1
  }));
}
