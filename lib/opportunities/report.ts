import {
  opportunityReasonLabel,
  parseOpportunityReasonCodes
} from "./reason-labels";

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
  prerequisiteHash: string | null;
  staleAt: Date | null;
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
  researchPrerequisiteHash: string | null;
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
  const reasons = parseOpportunityReasonCodes(raw);
  return reasons.length ? reasons.map(opportunityReasonLabel).join("; ") : EMPTY;
}

function captureRange(evidences: readonly ReportEvidence[]): string {
  const timestamps = evidences
    .map((evidence) => evidence.capturedAt)
    .filter((capturedAt) => Number.isFinite(capturedAt.getTime()))
    .sort((left, right) => left.getTime() - right.getTime());
  if (timestamps.length === 0) return EMPTY;
  return `${timestamps[0].toISOString()} — ${timestamps[timestamps.length - 1].toISOString()}`;
}

function currentDecisionEvidence(item: OpportunityReportItem, reportTime: Date): ReportEvidence[] {
  const prerequisiteHash = item.researchPrerequisiteHash;
  if (!prerequisiteHash || !/^[a-f0-9]{64}$/u.test(prerequisiteHash)) return [];
  return item.evidences.filter((evidence) =>
    (evidence.staleAt === null || evidence.staleAt > reportTime) &&
    evidence.prerequisiteHash === prerequisiteHash &&
    (evidence.source === "ml_official" || evidence.source === "public_page")
  );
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

function reportRow(item: OpportunityReportItem, reportTime: Date): CsvCell[] {
  const prices = parsePrices(item.priceEvidenceJson);
  const currentEvidence = currentDecisionEvidence(item, reportTime);
  const officialEvidenceCount = currentEvidence.filter((evidence) => evidence.source === "ml_official").length;
  const publicCaptureCount = currentEvidence.filter((evidence) => evidence.source === "public_page").length;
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
    captureRange(currentEvidence),
    textOrEmpty(item.finalistProductReviewId)
  ];
}

export function buildOpportunityReport(study: OpportunityReportStudy, reportTime: Date = new Date()): string {
  const rows: CsvCell[][] = [
    [...OPPORTUNITY_REPORT_COLUMNS],
    ...orderedItems(study).map((item) => reportRow(item, reportTime))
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
