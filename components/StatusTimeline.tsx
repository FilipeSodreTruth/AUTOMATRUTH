import { ReviewDecision, AiGeneration, ExportStatus } from "@prisma/client";
import { Panel } from "@/components/hud";
import { productStatusLabel, shortDate } from "@/lib/utils";

// Enums do banco -> rotulo leigo em pt-BR (mesmo espirito do reasonLabel da
// pagina do produto). Valor desconhecido cai no proprio texto, nunca quebra.
const DECISION_LABEL: Record<string, string> = {
  confirmed: "Anúncio do ML confirmado",
  visual_reference: "Anúncio usado como referência visual",
  partial_reference: "Anúncio usado como referência parcial",
  manual_source: "Dados preenchidos manualmente",
  ignored_ml: "Sem anúncio do Mercado Livre",
  variation_no_ml: "Variação sem anúncio próprio"
};
const TECH_LABEL: Record<string, string> = {
  sim: "usa a ficha técnica do ML",
  nao: "não usa a ficha técnica do ML",
  parcial: "usa a ficha técnica em parte"
};
const EXPORT_LABEL: Record<string, string> = {
  success: "Exportação concluída",
  done: "Exportação concluída",
  exported: "Exportação concluída",
  error: "Exportação falhou",
  pending: "Exportação pendente"
};

// `bare`: sem o Card/titulo proprios (para usar dentro de uma secao recolhivel).
export function StatusTimeline({ decisions, ai, exports, bare = false }: { decisions: ReviewDecision[]; ai: AiGeneration[]; exports: ExportStatus[]; bare?: boolean }) {
  const items = [
    ...decisions.map((item) => ({
      date: item.createdAt,
      title: DECISION_LABEL[String(item.decision)] ?? `Decisão: ${item.decision}`,
      detail: TECH_LABEL[String(item.useTechnicalMl)] ?? `Ficha técnica do ML: ${item.useTechnicalMl}`
    })),
    ...ai.map((item) => ({ date: item.createdAt, title: productStatusLabel(item.status), detail: item.titleSeo ?? "Sem título" })),
    ...exports.map((item) => ({
      date: item.createdAt,
      title: EXPORT_LABEL[String(item.status)] ?? `Exportação: ${item.status}`,
      detail: item.target
    }))
  ].sort((a, b) => Number(new Date(b.date)) - Number(new Date(a.date)));

  const content = (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div key={`${item.title}-${index}`} className="border-l-2 pl-3" style={{ borderColor: "var(--line)" }}>
          <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>{item.title}</p>
          <p className="text-xs" style={{ color: "var(--muted)" }}>{shortDate(item.date)} · {item.detail}</p>
        </div>
      ))}
      {items.length === 0 && <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma decisão registrada ainda.</p>}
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
