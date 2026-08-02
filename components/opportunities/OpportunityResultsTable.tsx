"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Chip, Panel } from "@/components/hud";

export type OpportunityResultRow = {
  id: string;
  batchId: string;
  product: string;
  sourceCode: string | null;
  demandLevel: string | null;
  competitionLevel: string | null;
  priceObserved: string | null;
  confidence: string | null;
  conclusion: string | null;
  researchStatus: string | null;
  photoStatus: string | null;
  hasProfile: boolean;
};

const CONCLUSIONS = [
  ["investigate_first", "Investigar primeiro"],
  ["small_batch_test", "Testar lote pequeno"],
  ["request_information", "Pedir mais informações"],
  ["do_not_prioritize", "Não priorizar agora"],
  ["inconclusive", "Análise inconclusiva"]
] as const;

const conclusionLabel = new Map<string, string>(CONCLUSIONS);
const demandLabels: Record<string, string> = { strong: "Forte", moderate: "Moderada", insufficient: "Insuficiente" };
const competitionLabels: Record<string, string> = { low: "Baixa", medium: "Média", high: "Alta", unavailable: "Ausente" };
const confidenceLabels: Record<string, string> = { high: "Alta", medium: "Média", low: "Baixa" };

function tone(value: string | null): "ok" | "warn" | "danger" | "info" | "muted" {
  if (value === "investigate_first" || value === "strong" || value === "high") return "ok";
  if (value === "small_batch_test" || value === "moderate" || value === "medium") return "warn";
  if (value === "do_not_prioritize") return "danger";
  if (value === "request_information" || value === "running") return "info";
  return "muted";
}

function pendingLabel(row: OpportunityResultRow) {
  if (row.photoStatus !== "confirmed") return "Confirmar foto";
  if (!row.hasProfile) return "Confirmar perfil";
  if (!row.researchStatus || ["pending", "retryable", "error"].includes(row.researchStatus)) return "Executar pesquisa";
  if (row.researchStatus === "running") return "Pesquisa em andamento";
  if (row.researchStatus === "review") return "Revisar comparáveis";
  return "Concluído";
}

export function OpportunityResultsTable({ rows }: { rows: OpportunityResultRow[] }) {
  const [filter, setFilter] = useState<string>("all");
  const visible = useMemo(
    () => filter === "all" ? rows : rows.filter((row) => row.conclusion === filter),
    [filter, rows]
  );

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap gap-2 border-b p-3" style={{ borderColor: "var(--line)" }} aria-label="Filtrar por decisão">
        <button type="button" onClick={() => setFilter("all")} className="focus-ring rounded-full px-3 py-1.5 text-xs font-semibold" aria-pressed={filter === "all"} style={{ background: filter === "all" ? "var(--panel-inset)" : "transparent", color: "var(--ink)" }}>Todos</button>
        {CONCLUSIONS.map(([value, label]) => (
          <button key={value} type="button" onClick={() => setFilter(value)} className="focus-ring rounded-full px-3 py-1.5 text-xs font-semibold" aria-pressed={filter === value} style={{ background: filter === value ? "var(--panel-inset)" : "transparent", color: "var(--ink)" }}>{label}</button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-[1080px] w-full border-collapse text-left text-sm">
          <thead style={{ background: "var(--panel-inset)", color: "var(--muted)" }}>
            <tr>{["Produto", "Demanda", "Concorrência", "Preço observado", "Confiança", "Decisão", "Progresso / pendência"].map((column) => <th key={column} scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{column}</th>)}</tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                <td className="px-4 py-3"><Link href={`/oportunidades/${row.id}`} className="focus-ring rounded font-semibold hover:underline">{row.product}</Link><p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>{row.sourceCode ? `Código ${row.sourceCode}` : "Código ausente"}</p></td>
                <td className="px-4 py-3"><Chip tone={tone(row.demandLevel)}>{row.demandLevel ? demandLabels[row.demandLevel] ?? row.demandLevel : "Pendente"}</Chip></td>
                <td className="px-4 py-3"><Chip tone={tone(row.competitionLevel)}>{row.competitionLevel ? competitionLabels[row.competitionLevel] ?? row.competitionLevel : "Pendente"}</Chip></td>
                <td className="px-4 py-3 tabular-nums">{row.priceObserved ?? "Ausente"}</td>
                <td className="px-4 py-3"><Chip tone={tone(row.confidence)}>{row.confidence ? confidenceLabels[row.confidence] ?? row.confidence : "Pendente"}</Chip></td>
                <td className="px-4 py-3"><Chip tone={tone(row.conclusion)}>{row.conclusion ? conclusionLabel.get(row.conclusion) ?? row.conclusion : "Análise inconclusiva"}</Chip></td>
                <td className="px-4 py-3"><Link href={`/oportunidades/${row.id}`} className="focus-ring rounded text-sm font-medium hover:underline" style={{ color: "var(--green-text)" }}>{pendingLabel(row)}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visible.length === 0 && <p className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto nesta decisão. Valores pendentes permanecem explícitos na visão Todos.</p>}
    </Panel>
  );
}
