const BARCODE_FORMAT = /^\d{8}$|^\d{12,14}$/;

export type NormalizeBarcodesResult = {
  valid: string[];
  invalid: string[];
};

// Normaliza uma lista colada (1 codigo por linha): remove espacos/hifens
// internos, descarta linha vazia, valida formato (so digitos, 8-14 chars) e
// deduplica dentro da MESMA importacao. Dedup contra codigos ja existentes no
// banco fica por conta de quem chama (precisa de acesso ao Prisma).
export function normalizeBarcodeLines(raw: string): NormalizeBarcodesResult {
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const valid = new Set<string>();
  const invalid: string[] = [];
  for (const line of lines) {
    const cleaned = line.replace(/[\s-]/g, "");
    if (BARCODE_FORMAT.test(cleaned)) {
      valid.add(cleaned);
    } else {
      invalid.push(line);
    }
  }
  return { valid: Array.from(valid), invalid };
}
