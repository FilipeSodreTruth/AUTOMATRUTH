import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OUTPUT_HEADERS = [
  "codigo",
  "nome",
  "marca",
  "segmento",
  "tipo",
  "tecido",
  "tamanhos",
  "cores",
  "referenciafoto",
  "paginapdf",
  "observacoes"
] as const;

const REQUIRED_HEADERS = {
  code: ["codigo"],
  name: ["nome"],
  sizes: ["tamanhos", "tamanho"],
  photo: ["arquivodafoto", "referenciafoto", "fotoref", "foto"],
  measuredColors: ["coreshexmedido", "coreshex"],
  type: ["tipo", "tipodeproduto", "tipoproduto", "tipodepeca", "modelagem"],
  fabric: ["tecidolinha", "tecido", "linha"],
  brand: ["marca"],
  segment: ["segmento"],
  page: ["paginadopdf", "paginapdf", "pagina"],
  notes: ["observacoes", "observacao", "notas", "nota"]
} as const;

const NAMED_COLORS_HEADERS = ["cores", "cor"];

const COLOR_PALETTE = [
  ["Preto", "#000000"],
  ["Cinza", "#808080"],
  ["Azul-marinho", "#000080"],
  ["Branco", "#FFFFFF"],
  ["Rosa", "#FFC0CB"],
  ["Marrom", "#8B4513"],
  ["Vermelho", "#FF0000"],
  ["Verde", "#008000"],
  ["Amarelo", "#FFFF00"],
  ["Laranja", "#FFA500"],
  ["Roxo", "#800080"],
  ["Bege", "#F5F5DC"]
] as const;

function parseCsvRows(text: string): string[][] {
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

  if (quoted) throw new Error("invalid CSV: unterminated quoted field");
  row.push(field);
  if (row.some((value) => value.length > 0)) rows.push(row);
  return rows;
}

function normalizeHeader(value: string): string {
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

function findHeader(headers: Map<string, number>, aliases: readonly string[]): number | undefined {
  const alias = aliases.find((candidate) => headers.has(candidate));
  return alias === undefined ? undefined : headers.get(alias);
}

function parseList(value: string | undefined): string[] {
  return normalizeValue(value)
    .split(/[|,;\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function uniqueValues(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLocaleLowerCase("pt-BR");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function nearestColorName(hex: string): string {
  const source = [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)].map((component) => Number.parseInt(component, 16));
  let nearestName: string = COLOR_PALETTE[0][0];
  let shortestDistance = Number.POSITIVE_INFINITY;

  for (const [name, paletteHex] of COLOR_PALETTE) {
    const palette = [paletteHex.slice(1, 3), paletteHex.slice(3, 5), paletteHex.slice(5, 7)].map((component) =>
      Number.parseInt(component, 16)
    );
    const distance = source.reduce((total, component, index) => total + (component - palette[index]) ** 2, 0);
    if (distance < shortestDistance) {
      nearestName = name;
      shortestDistance = distance;
    }
  }
  return nearestName;
}

function escapeCsv(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function adaptSangosCsv(source: string): string {
  const [headerRow, ...dataRows] = parseCsvRows(source);
  if (!headerRow) throw new Error("missing required heading: Código");

  const headers = new Map<string, number>();
  headerRow.forEach((header, index) => headers.set(normalizeHeader(header), index));
  const headerIndexes = Object.fromEntries(
    Object.entries(REQUIRED_HEADERS).map(([field, aliases]) => {
      const index = findHeader(headers, aliases);
      if (index === undefined) throw new Error(`missing required heading: ${aliases[0]}`);
      return [field, index];
    })
  ) as Record<keyof typeof REQUIRED_HEADERS, number>;
  const namedColorsIndex = findHeader(headers, NAMED_COLORS_HEADERS);
  const seenCodes = new Set<string>();
  const outputRows = dataRows.map((row, rowIndex) => {
    const sourceRowNumber = rowIndex + 2;
    const code = normalizeValue(row[headerIndexes.code]);
    const name = normalizeValue(row[headerIndexes.name]);
    if (!code) throw new Error(`empty code at source row ${sourceRowNumber}`);
    if (!name) throw new Error(`empty name at source row ${sourceRowNumber}`);
    if (seenCodes.has(code)) throw new Error(`duplicate code at source row ${sourceRowNumber}: ${code}`);
    seenCodes.add(code);

    const pageText = normalizeValue(row[headerIndexes.page]);
    const page = Number(pageText);
    if (!/^\d+$/.test(pageText) || !Number.isInteger(page) || page < 1 || page > 44) {
      throw new Error(`invalid page at source row ${sourceRowNumber}: ${pageText || "(empty)"}`);
    }

    const namedColors = uniqueValues(parseList(namedColorsIndex === undefined ? undefined : row[namedColorsIndex]));
    const measuredColors = row[headerIndexes.measuredColors] ?? "";
    const colors = namedColors.length > 0
      ? namedColors
      : uniqueValues((measuredColors.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map(nearestColorName));
    const notes = normalizeNotes(row[headerIndexes.notes]);
    const observations = namedColors.length === 0 && colors.length > 0
      ? [notes, "Cores derivadas dos HEX medidos."].filter(Boolean).join("; ")
      : notes;

    return [
      code,
      name,
      normalizeValue(row[headerIndexes.brand]),
      normalizeValue(row[headerIndexes.segment]),
      normalizeValue(row[headerIndexes.type]),
      normalizeValue(row[headerIndexes.fabric]),
      uniqueValues(parseList(row[headerIndexes.sizes])).join("|"),
      colors.join("|"),
      normalizeValue(row[headerIndexes.photo]),
      String(page),
      observations
    ];
  });

  return [OUTPUT_HEADERS.join(","), ...outputRows.map((row) => row.map(escapeCsv).join(","))].join("\n") + "\n";
}

function runCli(inputPath: string, outputPath: string): void {
  if (resolve(inputPath) === resolve(outputPath)) throw new Error("input and output paths must be different");
  const output = adaptSangosCsv(readFileSync(inputPath, "utf8"));
  writeFileSync(outputPath, output, "utf8");
  const productCount = output.trim().split(/\r?\n/).length - 1;
  console.log(`${productCount} produtos adaptados`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , inputPath, outputPath] = process.argv;
  if (!inputPath || !outputPath || process.argv.length !== 4) {
    throw new Error("usage: tsx scripts/adapt-sangos-opportunity-csv.ts <input.csv> <output.csv>");
  }
  runCli(inputPath, outputPath);
}
