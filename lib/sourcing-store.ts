import type { SourcingAnalysis } from "@/lib/sourcing-analyze";

// Converte uma SourcingAnalysis no patch do SourcingItem (campos rapidos para
// listar/ordenar + o JSON completo da analise).
export function analysisToItemUpdate(analysis: SourcingAnalysis) {
  return {
    matched: analysis.matched,
    matchVia: analysis.matchVia,
    confidence: analysis.matched ? analysis.matchConfidence : null,
    score: analysis.matched && analysis.hasData ? analysis.score : null,
    analysis: JSON.stringify(analysis),
    analyzedAt: new Date()
  };
}

// Custo da planilha -> numero (virgula decimal). Compartilhado pela criacao do lote.
export function parseCost(v: any): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  let s = String(v).replace(/[^\d.,-]/g, "").trim();
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}
