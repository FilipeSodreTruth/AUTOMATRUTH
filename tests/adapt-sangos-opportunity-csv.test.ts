import { describe, expect, it } from "vitest";

import { adaptSangosCsv } from "../scripts/adapt-sangos-opportunity-csv";
import { parseOpportunityCatalogCsv } from "@/lib/opportunities/catalog";

const sourceHeader = [
  "C\u00f3digo",
  "Nome",
  "Cores",
  "Tamanhos",
  "Arquivo da foto",
  "Cores (HEX medido)",
  "Tipo",
  "Tecido / Linha",
  "Marca",
  "Segmento",
  "P\u00e1gina do PDF",
  "Observa\u00e7\u00f5es"
].join(",");

function sourceRow(overrides: Record<string, string> = {}): string {
  const values = {
    code: "4726",
    name: '"REGATA, DRAPEADA"',
    colors: "",
    sizes: '"P, M; G|GG | M"',
    photo: '"4726, frente.jpg"',
    measuredColors: '"#020202 #7A7A7A #181988 #FDFDFD #F569A0 #5C3234"',
    type: "REGATA",
    fabric: '"VISCOLYCRA, linha leve"',
    brand: "Sango's Malhas",
    segment: "Adulto",
    page: "2",
    notes: '"nota, com ""aspas"""',
    ...overrides
  };
  return [
    values.code,
    values.name,
    values.colors,
    values.sizes,
    values.photo,
    values.measuredColors,
    values.type,
    values.fabric,
    values.brand,
    values.segment,
    values.page,
    values.notes
  ].join(",");
}

describe("adaptSangosCsv", () => {
  it("preserves factual fields, escapes quoted commas, normalizes sizes, and derives the fixed palette", () => {
    const output = adaptSangosCsv(`${sourceHeader}\r\n${sourceRow()}\r\n`);

    expect(output.split("\n")[0]).toBe(
      "codigo,nome,marca,segmento,tipo,tecido,tamanhos,cores,referenciafoto,paginapdf,observacoes"
    );
    expect(output).toContain('"REGATA, DRAPEADA"');
    expect(output).toContain('"nota, com ""aspas""; Cores derivadas dos HEX medidos."');

    expect(parseOpportunityCatalogCsv(output)).toEqual([
      {
        code: "4726",
        name: "REGATA, DRAPEADA",
        brand: "Sango's Malhas",
        segment: "Adulto",
        garmentType: "REGATA",
        fabricLine: "VISCOLYCRA, linha leve",
        sizes: ["P", "M", "G", "GG"],
        colors: ["Preto", "Cinza", "Azul-marinho", "Branco", "Rosa", "Marrom"],
        sourcePhotoRef: "4726, frente.jpg",
        sourcePage: 2,
        notes: 'nota, com "aspas"; Cores derivadas dos HEX medidos.'
      }
    ]);
  });

  it("preserves named colors and omits the derivation note", () => {
    const output = adaptSangosCsv(
      `${sourceHeader}\n${sourceRow({ colors: '"Azul, Verde|Azul"', measuredColors: "#000000", notes: "observa\u00e7\u00e3o" })}\n`
    );

    const [product] = parseOpportunityCatalogCsv(output);
    expect(product.colors).toEqual(["Azul", "Verde"]);
    expect(product.notes).toBe("observa\u00e7\u00e3o");
  });

  it("accepts accent-insensitive source headings", () => {
    const header = sourceHeader
      .replace("C\u00f3digo", "codigo")
      .replace("P\u00e1gina do PDF", "pagina do pdf")
      .replace("Observa\u00e7\u00f5es", "observacoes");

    const [product] = parseOpportunityCatalogCsv(adaptSangosCsv(`${header}\n${sourceRow()}\n`));
    expect(product.code).toBe("4726");
    expect(product.sourcePage).toBe(2);
  });

  it.each([
    ["missing required headings", "C\u00f3digo,Nome\n4726,Regata\n", /missing required heading/i],
    ["empty code", `${sourceHeader}\n${sourceRow({ code: "" })}\n`, /empty code/i],
    ["empty name", `${sourceHeader}\n${sourceRow({ name: "" })}\n`, /empty name/i],
    ["invalid page", `${sourceHeader}\n${sourceRow({ page: "45" })}\n`, /invalid page/i],
    ["duplicate code", `${sourceHeader}\n${sourceRow()}\n${sourceRow({ name: "OUTRA" })}\n`, /duplicate code/i]
  ])("rejects %s", (_caseName, source, expectedError) => {
    expect(() => adaptSangosCsv(source)).toThrow(expectedError);
  });
});
