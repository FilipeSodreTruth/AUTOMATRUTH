import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseOpportunityCatalogCsv } from "@/lib/opportunities/catalog";

const fixture = readFileSync("tests/fixtures/opportunities/catalog.csv", "utf8");

describe("parseOpportunityCatalogCsv", () => {
  it("normalizes BOM/Portuguese headers and preserves catalog fields", () => {
    const rows = parseOpportunityCatalogCsv(fixture);

    expect(rows).toHaveLength(8);
    expect(rows[0]).toEqual({
      code: "6385",
      name: "LEGGING BOLSO",
      brand: "Sango's Fitness",
      segment: "Plus Size",
      garmentType: "LEGGING COM BOLSO",
      fabricLine: "SUPLEX",
      sizes: ["P PLUS", "GG PLUS"],
      colors: ["PRETO", "ROXO"],
      sourcePhotoRef: "6385.jpg",
      sourcePage: 18,
      notes: "bolso lateral"
    });
  });

  it("handles quoted commas, escaped row breaks, and comma-separated arrays", () => {
    const rows = parseOpportunityCatalogCsv(fixture);

    expect(rows[1]).toMatchObject({
      code: "6386",
      name: "REGATA, DRAPEADA",
      sizes: ["P PLUS", "M PLUS"],
      colors: ["AZUL", "VERDE"],
      notes: "nota com vírgula,\ne quebra de linha"
    });
  });
});
