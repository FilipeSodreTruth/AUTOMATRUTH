import { fromJsonString } from "@/lib/json";
import { productStatusLabel } from "@/lib/utils";

// Entrada minima: qualquer objeto de produto do Prisma serve (campos opcionais).
export type StatusHumanoInput = {
  status: string;
  useOwnImages?: boolean | null;
  ownImages?: string | null; // JSON string de URLs (campo do Prisma)
  images?: Array<{ status: string }> | null;
  blingExportedAt?: Date | string | null;
  olistExportedAt?: Date | string | null;
};

export type StatusGroup = "revisar" | "andamento" | "pronto" | "exportado" | "proibido";
export type StatusHumanoResult = {
  text: string;
  tone: "ok" | "warn" | "info" | "danger" | "muted";
  group: StatusGroup;
};

// Contagem de imagens visiveis (rejeitadas voltam pra fila do robo e nao contam).
// Mesma regra do antigo imageBadge (DashboardProductGrid.tsx:50-60).
function imageCounts(images?: Array<{ status: string }> | null) {
  const visible = (images ?? []).filter((i) => i.status !== "rejected");
  return {
    generating: visible.filter((i) => i.status === "generating").length,
    pending: visible.filter((i) => i.status === "pending_review").length,
    approved: visible.filter((i) => i.status === "approved").length,
    generated: visible.filter((i) => i.status === "approved" || i.status === "pending_review").length
  };
}

function hasOwnImages(p: StatusHumanoInput) {
  if (p.useOwnImages) return true;
  return fromJsonString<string[]>(p.ownImages ?? null, []).filter((u) => typeof u === "string" && u.trim()).length > 0;
}

// Categoria de imagem (era imageCategory em DashboardProductGrid.tsx:25-35).
export function imageCategory(p: Omit<StatusHumanoInput, "status"> & { status?: string }): "own" | "approved" | "review" | "generating" | "none" {
  if (hasOwnImages({ status: "", ...p })) return "own";
  const c = imageCounts(p.images);
  if (c.approved >= 4) return "approved";
  if (c.pending > 0 || c.approved > 0) return "review";
  if (c.generating > 0) return "generating";
  return "none";
}

const REVIEWED_NO_TEXT = new Set([
  "confirmed", "partial_reference", "visual_reference", "manual_source", "ignored_ml", "variation_no_ml"
]);

// UM status por produto, em linguagem de leigo. Prioridade de cima pra baixo:
// problema > exportado > acao humana pendente > maquina trabalhando > pronto.
export function statusHumano(p: StatusHumanoInput): StatusHumanoResult {
  if (p.status === "prohibited") return { text: "Proibido em marketplace", tone: "danger", group: "proibido" };
  // Exportado para QUALQUER ERP conta como exportado. O texto diz pra qual foi:
  // so Bling, so Olist, ou os dois ("Exportado ✓"). Status "exported" (planilha)
  // continua contando como Bling.
  const viaBling = Boolean(p.blingExportedAt) || p.status === "exported";
  const viaOlist = Boolean(p.olistExportedAt);
  if (viaBling && viaOlist) return { text: "Exportado ✓", tone: "info", group: "exportado" };
  if (viaBling) return { text: "Exportado pro Bling", tone: "info", group: "exportado" };
  if (viaOlist) return { text: "Exportado pro Olist", tone: "info", group: "exportado" };
  if (p.status === "export_error") return { text: "Erro ao exportar", tone: "danger", group: "revisar" };
  if (p.status === "pending_review" || p.status === "reviewing") return { text: "Falta revisar", tone: "warn", group: "revisar" };
  if (p.status === "ai_pending") return { text: "Gerando texto...", tone: "info", group: "andamento" };
  if (p.status === "ai_rejected") return { text: "Texto reprovado", tone: "warn", group: "revisar" };
  if (p.status === "ai_generated") return { text: "Texto para aprovar", tone: "warn", group: "revisar" };

  const own = hasOwnImages(p);
  const img = imageCounts(p.images);
  if (!own && img.generating > 0) return { text: `Gerando fotos (${img.generated}/4)`, tone: "info", group: "andamento" };

  if (p.status === "ai_approved" || p.status === "ready_to_export") {
    if (!own && img.approved < 4 && (img.pending > 0 || img.approved > 0)) {
      return { text: `Fotos para aprovar (${img.generated}/4)`, tone: "warn", group: "revisar" };
    }
    return { text: "Pronto para exportar", tone: "ok", group: "pronto" };
  }

  if (REVIEWED_NO_TEXT.has(p.status)) return { text: "Falta gerar o texto", tone: "muted", group: "revisar" };

  // Fallback: nunca quebrar por status novo — mostra o rotulo tecnico existente.
  return { text: productStatusLabel(p.status), tone: "muted", group: "revisar" };
}

// Filtro unico do operador: Todos / Falta revisar / Prontos / Exportados.
export const OPERATOR_FILTERS = [
  ["todos", "Todos"],
  ["revisar", "Falta revisar"],
  ["prontos", "Prontos"],
  ["exportados", "Exportados"]
] as const;
export type OperatorFilter = (typeof OPERATOR_FILTERS)[number][0];

export function matchesFilter(p: StatusHumanoInput, filter: string): boolean {
  const group = statusHumano(p).group;
  if (filter === "revisar") return group === "revisar";
  if (filter === "prontos") return group === "pronto";
  if (filter === "exportados") return group === "exportado";
  return true; // "todos" e qualquer valor invalido
}
