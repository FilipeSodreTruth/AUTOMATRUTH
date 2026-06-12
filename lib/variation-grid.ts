// Expansao de grade de variacoes na importacao.
//
// Uma linha de variacao cujo nome esta no formato de atributos com valores
// multiplos ("Cor:Preto;Tamanho:P,M,G,GG") vira uma linha por combinacao:
//   A1234-2 + Tamanho:P,M,G,GG -> A1234-2-P, A1234-2-M, A1234-2-G, A1234-2-GG
// O sufixo do SKU e formado pelos valores dos atributos expandidos, na ordem.
// Linhas com um valor por atributo ("Cor:Preto;Tamanho:P") seguem inalteradas.

type Row = Record<string, string>;

const NAME_KEYS = ["Nome do Produto", "Nome"];
const SKU_KEYS = ["Código SKU", "Codigo", "SKU"];
const GTIN_KEYS = ["GTIN/EAN (Código de Barras)", "GTIN"];

export function expandVariationGrids(rows: Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    const type = relationTypeOf(row);
    const name = readField(row, NAME_KEYS);
    if (type !== "variation" || !isAttributeName(name)) {
      out.push(row);
      continue;
    }

    const attrs = parseAttributes(name);
    if (!attrs.some((attr) => attr.values.length > 1)) {
      out.push(row);
      continue;
    }

    const baseSku = readField(row, SKU_KEYS);
    for (const combo of cartesian(attrs)) {
      const expandedName = combo.map((item) => `${item.key}:${item.value}`).join(";");
      const suffix = combo
        .filter((item) => item.expanded)
        .map((item) => sanitizeSkuPart(item.value))
        .filter(Boolean)
        .join("-");
      const next: Row = { ...row };
      writeField(next, NAME_KEYS, expandedName);
      if (baseSku) writeField(next, SKU_KEYS, suffix ? `${baseSku}-${suffix}` : baseSku);
      // GTIN nao pode se repetir entre variacoes: linhas expandidas saem sem GTIN.
      if (readField(next, GTIN_KEYS)) writeField(next, GTIN_KEYS, "");
      out.push(next);
    }
  }
  return out;
}

// Nome no formato "Chave:Valor(es)" com pares separados por ";".
export function isAttributeName(value: string) {
  return /^[^:;]{1,20}:[^:;]+(;[^:;]{1,20}:[^:;]+)*$/.test(String(value ?? "").trim());
}

function parseAttributes(name: string) {
  return name
    .split(";")
    .map((pair) => {
      const separator = pair.indexOf(":");
      const key = pair.slice(0, separator).trim();
      const values = pair
        .slice(separator + 1)
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      return { key, values };
    })
    .filter((attr) => attr.key && attr.values.length);
}

function cartesian(attrs: Array<{ key: string; values: string[] }>) {
  let combos: Array<Array<{ key: string; value: string; expanded: boolean }>> = [[]];
  for (const attr of attrs) {
    const expanded = attr.values.length > 1;
    combos = combos.flatMap((combo) => attr.values.map((value) => [...combo, { key: attr.key, value, expanded }]));
  }
  return combos;
}

function sanitizeSkuPart(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toUpperCase();
}

function relationTypeOf(row: Row) {
  const text = String(row["Tipo de Produto"] ?? row.TipoProduto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (text === "variacao" || text === "variation") return "variation";
  return text;
}

function readField(row: Row, keys: string[]) {
  for (const key of keys) {
    const actual = findKey(row, key);
    if (actual && String(row[actual] ?? "").trim()) return String(row[actual]).trim();
  }
  return "";
}

function writeField(row: Row, keys: string[], value: string) {
  for (const key of keys) {
    const actual = findKey(row, key);
    if (actual) {
      row[actual] = value;
      return;
    }
  }
  row[keys[0]] = value;
}

// Compara cabecalhos ignorando acentos/caixa/espacos extras.
function findKey(row: Row, target: string) {
  const normalizedTarget = normalizeKey(target);
  return Object.keys(row).find((key) => normalizeKey(key) === normalizedTarget);
}

function normalizeKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
