import { ReviewDecision, AiGeneration, ExportStatus } from "@prisma/client";
import { Card } from "@/components/ui";
import { productStatusLabel, shortDate } from "@/lib/utils";

export function StatusTimeline({ decisions, ai, exports }: { decisions: ReviewDecision[]; ai: AiGeneration[]; exports: ExportStatus[] }) {
  const items = [
    ...decisions.map((item) => ({ date: item.createdAt, title: `Decisao: ${item.decision}`, detail: `Tecnico ML: ${item.useTechnicalMl}` })),
    ...ai.map((item) => ({ date: item.createdAt, title: productStatusLabel(item.status), detail: item.titleSeo ?? "Sem titulo" })),
    ...exports.map((item) => ({ date: item.createdAt, title: `Exportacao: ${item.status}`, detail: item.target }))
  ].sort((a, b) => Number(new Date(b.date)) - Number(new Date(a.date)));

  return (
    <Card className="p-5">
      <h2 className="mb-4 text-base font-semibold">Linha do tempo</h2>
      <div className="space-y-3">
        {items.map((item, index) => (
          <div key={`${item.title}-${index}`} className="border-l-2 border-slate-200 dark:border-slate-700 pl-3">
            <p className="text-sm font-medium">{item.title}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{shortDate(item.date)} · {item.detail}</p>
          </div>
        ))}
        {items.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Nenhuma decisao registrada ainda.</p>}
      </div>
    </Card>
  );
}
