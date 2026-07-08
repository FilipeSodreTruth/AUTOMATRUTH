import { ReviewDecision, AiGeneration, ExportStatus } from "@prisma/client";
import { Panel } from "@/components/hud";
import { productStatusLabel, shortDate } from "@/lib/utils";

// `bare`: sem o Card/titulo proprios (para usar dentro de uma secao recolhivel).
export function StatusTimeline({ decisions, ai, exports, bare = false }: { decisions: ReviewDecision[]; ai: AiGeneration[]; exports: ExportStatus[]; bare?: boolean }) {
  const items = [
    ...decisions.map((item) => ({ date: item.createdAt, title: `Decisão: ${item.decision}`, detail: `Técnico ML: ${item.useTechnicalMl}` })),
    ...ai.map((item) => ({ date: item.createdAt, title: productStatusLabel(item.status), detail: item.titleSeo ?? "Sem título" })),
    ...exports.map((item) => ({ date: item.createdAt, title: `Exportação: ${item.status}`, detail: item.target }))
  ].sort((a, b) => Number(new Date(b.date)) - Number(new Date(a.date)));

  const content = (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div key={`${item.title}-${index}`} className="border-l-2 pl-3" style={{ borderColor: "var(--line)" }}>
          <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>{item.title}</p>
          <p className="text-xs" style={{ color: "var(--muted)" }}>{shortDate(item.date)} · {item.detail}</p>
        </div>
      ))}
      {items.length === 0 && <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma decisao registrada ainda.</p>}
    </div>
  );

  if (bare) return content;
  return (
    <Panel variant="flat" className="p-5">
      <h2 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Linha do tempo</h2>
      {content}
    </Panel>
  );
}
