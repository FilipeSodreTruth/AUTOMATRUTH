import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseOpportunityCatalogCsv } from "@/lib/opportunities/catalog";
import { type CatalogProduct, selectStratifiedSample } from "@/lib/opportunities/sampler";

const fixture = readFileSync("tests/fixtures/opportunities/catalog.csv", "utf8");

const proportionalProducts: CatalogProduct[] = [
  { code: "A1", name: "A1", brand: "Alpha", segment: "Adulto", garmentType: "LEGGING", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "A2", name: "A2", brand: "Alpha", segment: "Adulto", garmentType: "TOP", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "A3", name: "A3", brand: "Alpha", segment: "Adulto", garmentType: "SHORT", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "A4", name: "A4", brand: "Alpha", segment: "Adulto", garmentType: "REGATA", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "A5", name: "A5", brand: "Alpha", segment: "Adulto", garmentType: "CALÇA", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "A6", name: "A6", brand: "Alpha", segment: "Adulto", garmentType: "MACAQUINHO", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "B1", name: "B1", brand: "Beta", segment: "Plus Size", garmentType: "LEGGING", fabricLine: "Y", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "B2", name: "B2", brand: "Beta", segment: "Plus Size", garmentType: "TOP", fabricLine: "Y", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" }
];

const garmentDiverseProducts: CatalogProduct[] = [
  { code: "D1", name: "D1", brand: "Delta", segment: "Adulto", garmentType: "LEGGING", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "D2", name: "D2", brand: "Delta", segment: "Adulto", garmentType: "LEGGING", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "D3", name: "D3", brand: "Delta", segment: "Adulto", garmentType: "TOP", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "D4", name: "D4", brand: "Delta", segment: "Adulto", garmentType: "SHORT", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" }
];

const coverageProducts: CatalogProduct[] = [
  { code: "E1", name: "E1", brand: "Epsilon", segment: "Adulto", garmentType: "LEGGING", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "E2", name: "E2", brand: "Epsilon", segment: "Adulto", garmentType: "TOP", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "E3", name: "E3", brand: "Epsilon", segment: "Adulto", garmentType: "SHORT", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "E4", name: "E4", brand: "Epsilon", segment: "Adulto", garmentType: "REGATA", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "E5", name: "E5", brand: "Epsilon", segment: "Adulto", garmentType: "CALÇA", fabricLine: "X", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "Z1", name: "Z1", brand: "Zeta", segment: "Infantil", garmentType: "LEGGING", fabricLine: "Y", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "Z2", name: "Z2", brand: "Zeta", segment: "Infantil", garmentType: "TOP", fabricLine: "Y", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "Z3", name: "Z3", brand: "Zeta", segment: "Infantil", garmentType: "SHORT", fabricLine: "Y", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "Z4", name: "Z4", brand: "Zeta", segment: "Infantil", garmentType: "REGATA", fabricLine: "Y", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
  { code: "Z5", name: "Z5", brand: "Zeta", segment: "Infantil", garmentType: "CALÇA", fabricLine: "Y", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" }
];

describe("selectStratifiedSample", () => {
  it("is seeded, unique, ordered, and annotates every selected row", () => {
    const rows = parseOpportunityCatalogCsv(fixture);
    const a = selectStratifiedSample(rows, 6, "pilot-seed-1");
    const b = selectStratifiedSample(rows, 6, "pilot-seed-1");

    expect(a).toEqual(b);
    expect(a).toHaveLength(6);
    expect(new Set(a.map((row) => row.code)).size).toBe(6);
    expect(new Set(a.map((row) => row.brand)).size).toBeGreaterThan(1);
    expect(a.every((row) => row.sampleReason.length > 0)).toBe(true);
    expect(a.map((row) => row.sampleOrder)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("allocates count four proportionally as three Alpha rows and one Beta row", () => {
    const sample = selectStratifiedSample(proportionalProducts, 4, "proportional-seed");

    expect(sample.filter((row) => row.stratum === "Alpha | Adulto")).toHaveLength(3);
    expect(sample.filter((row) => row.stratum === "Beta | Plus Size")).toHaveLength(1);
  });

  it("covers every qualifying brand and segment when the requested count can cover them", () => {
    const sample = selectStratifiedSample(coverageProducts, 2, "coverage-seed");

    expect(new Set(sample.map((row) => row.brand))).toEqual(new Set(["Epsilon", "Zeta"]));
    expect(new Set(sample.map((row) => row.segment))).toEqual(new Set(["Adulto", "Infantil"]));
  });

  it("prefers different garment types within one stratum when alternatives exist", () => {
    const sample = selectStratifiedSample(garmentDiverseProducts, 3, "diverse-seed");

    expect(new Set(sample.map((row) => row.garmentType)).size).toBe(3);
  });

  it("rejects a requested count larger than the catalog", () => {
    expect(() => selectStratifiedSample(proportionalProducts, 9, "too-many")).toThrow(RangeError);
  });

  it("rejects zero when qualifying coverage would be left uncovered", () => {
    expect(() => selectStratifiedSample(coverageProducts, 0, "zero-coverage")).toThrow(
      "count cannot cover all qualifying brand/segment guarantees: required minimum 2, received 0"
    );
  });

  it("rejects counts that cannot cover every qualifying brand and segment", () => {
    const products: CatalogProduct[] = [
      ...coverageProducts,
      { code: "O1", name: "O1", brand: "Omega", segment: "Juvenil", garmentType: "LEGGING", fabricLine: "Z", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
      { code: "O2", name: "O2", brand: "Omega", segment: "Juvenil", garmentType: "TOP", fabricLine: "Z", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
      { code: "O3", name: "O3", brand: "Omega", segment: "Juvenil", garmentType: "SHORT", fabricLine: "Z", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
      { code: "O4", name: "O4", brand: "Omega", segment: "Juvenil", garmentType: "REGATA", fabricLine: "Z", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" },
      { code: "O5", name: "O5", brand: "Omega", segment: "Juvenil", garmentType: "CALÇA", fabricLine: "Z", sizes: [], colors: [], sourcePhotoRef: "", sourcePage: 1, notes: "" }
    ];

    expect(() => selectStratifiedSample(products, 2, "not-enough-coverage")).toThrow(
      "count cannot cover all qualifying brand/segment guarantees: required minimum 3, received 2"
    );
  });
});
