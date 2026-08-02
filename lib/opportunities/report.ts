export const OPPORTUNITY_REPORT_COLUMNS = [
  "Código",
  "Produto",
  "Marca",
  "Segmento",
  "Peça",
  "Demanda",
  "Concorrência",
  "Preço mínimo",
  "Preço Q1",
  "Preço mediano",
  "Preço Q3",
  "Preço máximo",
  "Confiança",
  "Decisão",
  "Justificativas",
  "Fontes oficiais",
  "Capturas públicas",
  "Comparáveis excluídos",
  "Intervalo de captura",
  "ID do produto finalista"
] as const;

type ReportEvidence = {
  source: string;
  capturedAt: Date;
};

type ReportComparable = {
  included: boolean | null;
};

export type OpportunityReportItem = {
  id: string;
  createdAt: Date;
  sourceCode: string | null;
  inputName: string;
  brand: string | null;
  segment: string | null;
  garmentType: string | null;
  demandLevel: string | null;
  competitionLevel: string | null;
  priceEvidenceJson: string | null;
  evidenceConfidence: string | null;
  conclusion: string | null;
  conclusionReasons: string | null;
  finalistProductReviewId: string | null;
  evidences: ReportEvidence[];
  comparables: ReportComparable[];
};

export type OpportunityReportStudy = {
  name: string;
  createdAt: Date;
  sampleManifest: string | null;
  items: OpportunityReportItem[];
};

const EMPTY = "Ausente";

const DEMAND_LABELS: Readonly<Record<string, string>> = {
  strong: "Forte",
  moderate: "Moderada",
  insufficient: "Insuficiente"
};

const COMPETITION_LABELS: Readonly<Record<string, string>> = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
  unavailable: "Ausente"
};

const CONFIDENCE_LABELS: Readonly<Record<string, string>> = {
  high: "Alta",
  medium: "Média",
  low: "Baixa"
};

const CONCLUSION_LABELS: Readonly<Record<string, string>> = {
  investigate_first: "Investigar primeiro",
  small_batch_test: "Testar lote pequeno",
  request_information: "Pedir mais informações",
  do_not_prioritize: "Não priorizar agora",
  inconclusive: "Análise inconclusiva"
};

const REASON_LABELS: Readonly<Record<string, string>> = {
  "demand:confirmed_specific_official_signal": "Sinal oficial específico confirmado",
  "demand:related_official_signal_with_differences": "Sinal oficial relacionado, com diferenças para o produto",
  "demand:no_specific_official_signal_found": "Nenhum sinal oficial específico foi encontrado",
  "competition:at_least_three_indicators": "Concorrência avaliada com pelo menos três indicadores",
  "competition:fewer_than_three_indicators": "Menos de três indicadores de concorrência disponíveis",
  "competition:alert:top3_seller_share": "Vendas concentradas nos três principais vendedores",
  "competition:alert:sponsored_share": "Alta presença de anúncios patrocinados",
  "competition:alert:catalog_share": "Alta presença de anúncios de catálogo",
  "competition:alert:compressed_prices": "Faixa de preços concentrada",
  "competition:alert:full_or_free_shipping_share": "Alta presença de frete grátis ou Full",
  "confidence:confirmed_context_consistent_queries_and_at_least_15_comparables": "Contexto confirmado, consultas consistentes e pelo menos 15 comparáveis",
  "confidence:8_to_14_comparables_or_limited_query_divergence": "Entre 8 e 14 comparáveis ou divergência limitada entre consultas",
  "confidence:low_due_to_sample_or_ambiguous_context": "Confiança baixa por amostra insuficiente ou contexto ambíguo",
  "confidence:low_due_to_competition_indicator_coverage": "Confiança baixa por cobertura insuficiente dos indicadores de concorrência",
  "matrix:official_source_unavailable_or_partial": "Fonte oficial ausente ou parcial",
  "matrix:unresolved_query_divergence": "Divergência entre consultas ainda não resolvida",
  "matrix:fewer_than_three_competition_indicators": "Menos de três indicadores de concorrência disponíveis",
  "matrix:low_confidence_blocks_automatic_recommendation": "Confiança baixa impede recomendação automática",
  "conclusion:inconclusive": "Evidências insuficientes para uma conclusão",
  "conclusion:interesting_market_with_ambiguous_product_attributes": "Mercado interessante, mas os atributos do produto estão ambíguos",
  "conclusion:strong_demand_with_competitive_space": "Demanda forte com espaço competitivo",
  "conclusion:small_test_matrix_match": "Evidências recomendam um teste em lote pequeno",
  "conclusion:insufficient_evidence_with_high_competition": "Evidência insuficiente e concorrência alta",
  "conclusion:no_pilot_matrix_match": "O produto não atende às condições da matriz do piloto"
};

type PriceFields = {
  min: number | null;
  q1: number | null;
  median: number | null;
  q3: number | null;
  max: number | null;
};

type CsvCell = string | number;

function textOrEmpty(value: string | null): string {
  return value === null || value === "" ? EMPTY : value;
}

function label(value: string | null, labels: Readonly<Record<string, string>>): string {
  if (!value) return EMPTY;
  return labels[value] ?? value;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parsePrices(raw: string | null): PriceFields {
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new TypeError("invalid prices");
    const values = parsed as Record<string, unknown>;
    return {
      min: finiteNumber(values.min),
      q1: finiteNumber(values.q1),
      median: finiteNumber(values.median),
      q3: finiteNumber(values.q3),
      max: finiteNumber(values.max)
    };
  } catch {
    return { min: null, q1: null, median: null, q3: null, max: null };
  }
}

function priceCell(value: number | null): CsvCell {
  return value === null ? EMPTY : value;
}

function parseReasons(raw: string | null): string {
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    const candidates = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { reasons?: unknown }).reasons)
        ? (parsed as { reasons: unknown[] }).reasons
        : [];
    const reasons = candidates.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
    return reasons.length ? reasons.map((reason) => REASON_LABELS[reason] ?? `Motivo registrado: ${reason}`).join("; ") : EMPTY;
  } catch {
    return EMPTY;
  }
}

function captureRange(evidences: readonly ReportEvidence[]): string {
  const timestamps = evidences
    .filter((evidence) => evidence.source === "ml_official" || evidence.source === "public_page")
    .map((evidence) => evidence.capturedAt)
    .filter((capturedAt) => Number.isFinite(capturedAt.getTime()))
    .sort((left, right) => left.getTime() - right.getTime());
  if (timestamps.length === 0) return EMPTY;
  return `${timestamps[0].toISOString()} — ${timestamps[timestamps.length - 1].toISOString()}`;
}

function manifestOrder(raw: string | null): Map<string, number> {
  const result = new Map<string, number>();
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return result;
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const row = entry as Record<string, unknown>;
      if (typeof row.sourceCode !== "string" || typeof row.sampleOrder !== "number" || !Number.isFinite(row.sampleOrder)) continue;
      const current = result.get(row.sourceCode);
      if (current === undefined || row.sampleOrder < current) result.set(row.sourceCode, row.sampleOrder);
    }
  } catch {
    return result;
  }
  return result;
}

function orderedItems(study: OpportunityReportStudy): OpportunityReportItem[] {
  const order = manifestOrder(study.sampleManifest);
  return study.items.map((item, position) => ({ item, position })).sort((left, right) => {
    const leftOrder = left.item.sourceCode === null ? undefined : order.get(left.item.sourceCode);
    const rightOrder = right.item.sourceCode === null ? undefined : order.get(right.item.sourceCode);
    if (leftOrder !== undefined || rightOrder !== undefined) {
      if (leftOrder === undefined) return 1;
      if (rightOrder === undefined) return -1;
      if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    }
    const createdDifference = left.item.createdAt.getTime() - right.item.createdAt.getTime();
    if (createdDifference !== 0) return createdDifference;
    const idDifference = left.item.id.localeCompare(right.item.id);
    return idDifference !== 0 ? idDifference : left.position - right.position;
  }).map(({ item }) => item);
}

function protectFormula(value: string): string {
  if (/^[\u0000-\u001f\u007f]/u.test(value) || /^[\u0000-\u0020]*[=+\-@]/u.test(value)) return `'${value}`;
  return value;
}

function csvCell(value: CsvCell): string {
  if (typeof value === "number") return String(value);
  const safe = protectFormula(value);
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function reportRow(item: OpportunityReportItem): CsvCell[] {
  const prices = parsePrices(item.priceEvidenceJson);
  const officialEvidenceCount = item.evidences.filter((evidence) => evidence.source === "ml_official").length;
  const publicCaptureCount = item.evidences.filter((evidence) => evidence.source === "public_page").length;
  const excludedComparableCount = item.comparables.filter((comparable) => comparable.included === false).length;
  return [
    textOrEmpty(item.sourceCode),
    textOrEmpty(item.inputName),
    textOrEmpty(item.brand),
    textOrEmpty(item.segment),
    textOrEmpty(item.garmentType),
    label(item.demandLevel, DEMAND_LABELS),
    label(item.competitionLevel, COMPETITION_LABELS),
    priceCell(prices.min),
    priceCell(prices.q1),
    priceCell(prices.median),
    priceCell(prices.q3),
    priceCell(prices.max),
    label(item.evidenceConfidence, CONFIDENCE_LABELS),
    label(item.conclusion, CONCLUSION_LABELS),
    parseReasons(item.conclusionReasons),
    officialEvidenceCount,
    publicCaptureCount,
    excludedComparableCount,
    captureRange(item.evidences),
    textOrEmpty(item.finalistProductReviewId)
  ];
}

export function buildOpportunityReport(study: OpportunityReportStudy): string {
  const rows: CsvCell[][] = [
    [...OPPORTUNITY_REPORT_COLUMNS],
    ...orderedItems(study).map(reportRow)
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function opportunityReportFilename(study: Pick<OpportunityReportStudy, "name" | "createdAt">): string {
  const slug = study.name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 60)
    .replace(/-+$/u, "") || "estudo";
  const date = Number.isFinite(study.createdAt.getTime()) ? study.createdAt.toISOString().slice(0, 10) : "sem-data";
  return `oportunidades-${slug}-${date}.csv`;
}
