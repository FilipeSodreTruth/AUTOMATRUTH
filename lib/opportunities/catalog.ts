export type CatalogProduct = {
  code: string;
  name: string;
  brand: string;
  segment: string;
  garmentType: string;
  fabricLine: string;
  sizes: string[];
  colors: string[];
  sourcePhotoRef: string;
  sourcePage: number;
  notes: string;
};

const headerAliases: Record<keyof CatalogProduct, string[]> = {
  code: ["codigo", "cod", "codigoproduto", "codigodoproduto"],
  name: ["nome", "produto", "nomedoproduto", "nomeproduto"],
  brand: ["marca"],
  segment: ["segmento"],
  garmentType: ["tipo", "tipodeproduto", "tipoproduto", "tipodepeca", "modelagem"],
  fabricLine: ["tecidolinha", "tecido", "linha"],
  sizes: ["tamanhos", "tamanho"],
  colors: ["cores", "cor"],
  sourcePhotoRef: ["referenciadafoto", "referenciafoto", "fotoref", "foto"],
  sourcePage: ["paginadopdf", "paginapdf", "pagina"],
  notes: ["observacoes", "observacao", "notas", "nota"]
};

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else if (character === "\r" && text[index + 1] === "\n") {
        field += "\n";
        index += 1;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"') {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  row.push(field);
  if (row.some((value) => value.length > 0)) rows.push(row);
  return rows;
}

function normalizedHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function normalizeValue(value: string | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function normalizeNotes(value: string | undefined): string {
  return (value ?? "").trim().replace(/\r\n?/g, "\n");
}

function parseList(value: string | undefined): string[] {
  return normalizeValue(value)
    .split(/[|,;\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function valueAt(row: string[], headers: Map<string, number>, field: keyof CatalogProduct): string | undefined {
  const header = headerAliases[field].find((alias) => headers.has(alias));
  return header === undefined ? undefined : row[headers.get(header)!];
}

export function parseOpportunityCatalogCsv(text: string): CatalogProduct[] {
  const rows = parseCsvRows(text);
  const [headerRow, ...dataRows] = rows;
  if (!headerRow) return [];

  const headers = new Map<string, number>();
  headerRow.forEach((header, index) => headers.set(normalizedHeader(header), index));

  return dataRows.map((row) => ({
    code: normalizeValue(valueAt(row, headers, "code")),
    name: normalizeValue(valueAt(row, headers, "name")),
    brand: normalizeValue(valueAt(row, headers, "brand")),
    segment: normalizeValue(valueAt(row, headers, "segment")),
    garmentType: normalizeValue(valueAt(row, headers, "garmentType")),
    fabricLine: normalizeValue(valueAt(row, headers, "fabricLine")),
    sizes: parseList(valueAt(row, headers, "sizes")),
    colors: parseList(valueAt(row, headers, "colors")),
    sourcePhotoRef: normalizeValue(valueAt(row, headers, "sourcePhotoRef")),
    sourcePage: Number.parseInt(normalizeValue(valueAt(row, headers, "sourcePage")), 10) || 0,
    notes: normalizeNotes(valueAt(row, headers, "notes"))
  }));
}
