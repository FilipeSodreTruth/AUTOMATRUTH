export type AssistantProduct = {
  id: string;
  source: "local" | "bling";
  sku: string | null;
  gtin: string | null;
  name: string;
  status?: string;
  url?: string;
  fields?: Record<string, unknown>;
};
export type ProductLookup = {
  products: AssistantProduct[];
  complete: boolean;
  checkedAt: string;
  error?: string;
};
export type ComparisonInput = {
  row: number;
  sku: string;
  gtin: string;
  name: string;
};
export type ComparisonResult = ComparisonInput & {
  status:
    | "encontrado"
    | "ausente"
    | "ambiguo"
    | "conflito"
    | "identificador_invalido"
    | "nao_verificado";
  duplicate: boolean;
  matches: AssistantProduct[];
  reason: string;
  checkedAt: string;
};
export const normalizeComparisonGtin = (value: string) =>
  value.replace(/[\s.-]/g, "");
export function invalidIdentifier(value: string) {
  return (
    /^[\s]*[=+@-]/.test(value) ||
    /[\r\n\u0000]/.test(value) ||
    /^\d+[.,]\d+([eE][+-]?\d+)?$|^\d+[eE][+-]?\d+$/.test(value)
  );
}
export function invalidGtinIdentifier(value: string) {
  return (
    /^[\s]*[=+@-]/.test(value) ||
    /[\r\n\u0000]/.test(value) ||
    /[^\d .\t-]/.test(value)
  );
}
export async function compareRow(
  input: ComparisonInput,
  lookup: (query: { sku?: string; gtin?: string }) => Promise<ProductLookup>,
): Promise<ComparisonResult> {
  const base = {
    ...input,
    duplicate: false,
    matches: [] as AssistantProduct[],
    checkedAt: new Date().toISOString(),
  };
  const sku = input.sku.trim(),
    gtin = normalizeComparisonGtin(input.gtin);
  if (
    (!sku && !gtin) ||
    invalidIdentifier(input.sku) ||
    invalidGtinIdentifier(input.gtin) ||
    (gtin && !/^\d{8}$|^\d{12,14}$/.test(gtin))
  )
    return {
      ...base,
      status: "identificador_invalido",
      reason:
        "Informe SKU textual ou GTIN válido; fórmulas e números suspeitos não são aceitos.",
    };
  const sets: AssistantProduct[][] = [];
  let incomplete = false;
  for (const query of [
    ...(sku ? [{ sku }] : []),
    ...(gtin ? [{ gtin }] : []),
  ]) {
    try {
      const r = await lookup(query);
      base.checkedAt = r.checkedAt;
      incomplete ||= !r.complete || !!r.error;
      sets.push(
        r.products.filter((p) =>
          query.sku !== undefined
            ? p.sku === sku
            : normalizeComparisonGtin(p.gtin ?? "") === gtin,
        ),
      );
    } catch {
      incomplete = true;
      sets.push([]);
    }
  }
  const unique = new Map<string, AssistantProduct>();
  for (const p of sets.flat()) unique.set(`${p.source}:${p.id}`, p);
  base.matches = [...unique.values()];
  if (incomplete)
    return {
      ...base,
      status: "nao_verificado",
      reason: "Consulta falhou ou está incompleta; ausência não confirmada.",
    };
  if (sets.some((s) => s.length > 1))
    return {
      ...base,
      status: "ambiguo",
      reason: "Um identificador corresponde a mais de um produto.",
    };
  if (
    sku &&
    gtin &&
    sets[0]?.some((p) => p.gtin && normalizeComparisonGtin(p.gtin) !== gtin)
  )
    return {
      ...base,
      status: "conflito",
      reason: "O GTIN cadastrado para o SKU diverge do GTIN informado.",
    };
  if (
    sets.length === 2 &&
    sets.every((s) => s.length) &&
    base.matches.length > 1
  )
    return {
      ...base,
      status: "conflito",
      reason: "SKU e GTIN correspondem a produtos diferentes.",
    };
  return {
    ...base,
    status: base.matches.length ? "encontrado" : "ausente",
    reason: base.matches.length
      ? "Correspondência exata de identificador."
      : "Nenhum identificador encontrado em consulta completa.",
  };
}
export function comparisonCsv(
  results: ComparisonResult[],
  source: "local" | "bling" = "bling",
): string {
  const cell = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  return (
    "\ufeff" +
    [
      [
        "linha",
        "sku",
        "gtin",
        "nome",
        "status",
        "duplicado",
        "produtos",
        "origem_consulta",
        "identificadores_encontrados",
        "motivo",
        "verificado_em",
      ],
      ...results.map((r) => [
        r.row,
        r.sku,
        r.gtin,
        r.name,
        r.status,
        r.duplicate,
        r.matches.map((p) => p.id).join(", "),
        source,
        r.matches
          .map(
            (p) =>
              `${p.source}:${p.id} SKU=${p.sku ?? ""} GTIN=${p.gtin ?? ""}`,
          )
          .join(" | "),
        r.reason,
        r.checkedAt,
      ]),
    ]
      .map((row) => row.map(cell).join(";"))
      .join("\r\n")
  );
}
