import { ownImageCount, SLOTS_NECESSARIOS } from "@/lib/product-report";
import { productStatusLabel } from "@/lib/utils";
import { countsTowardsPhotoStatus } from "@/lib/image-roles";

// Entrada minima: qualquer objeto de produto do Prisma serve (campos opcionais).
export type StatusHumanoInput = {
  status: string;
  useOwnImages?: boolean | null;
  ownImages?: string | null; // JSON string de URLs (campo do Prisma)
  imageSet?: string;
  requiredPhotoCount?: number | null;
  baseOnly?: boolean | null;
  images?: Array<{ status: string; slot?: string | null }> | null;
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
//
// A tabela de medidas nunca fecha a meta. Referencias 5/6 so contam nos projetos
// novos de seis fotos; projetos existentes preservam o comportamento anterior.
function imageCounts(images: StatusHumanoInput["images"], requiredPhotoCount = SLOTS_NECESSARIOS, imageSet?: string) {
  if (imageSet === "moveis") requiredPhotoCount = 6;
  const relevantes = (images ?? []).filter((i) => i.status !== "rejected" && countsTowardsPhotoStatus(i.slot, imageSet));
  // Móveis e projetos antigos reduzem o alvo ao descartar. As metas maiores
  // de Padrão/Roupa preservam a exigência de outras fotos.
  const descartadas = relevantes.filter((i) => i.status === "discarded").length;
  const visible = relevantes.filter((i) => i.status !== "discarded");
  return {
    necessarios: Math.max(1, requiredPhotoCount - (imageSet === "moveis" || requiredPhotoCount === SLOTS_NECESSARIOS ? descartadas : 0)),
    generating: visible.filter((i) => i.status === "generating").length,
    pending: visible.filter((i) => i.status === "pending_review").length,
    approved: visible.filter((i) => i.status === "approved").length,
    generated: visible.filter((i) => i.status === "approved" || i.status === "pending_review").length
  };
}

// So o MODO "ja tenho minhas fotos" conta - nao cai mais pro conteudo cru de
// ownImages quando o modo esta desligado (isso fazia sobra de URL de uma troca
// de modo antiga acender "pronto pra exportar" sem as fotos de IA aprovadas).
function hasOwnImages(p: StatusHumanoInput) {
  return Boolean(p.useOwnImages);
}

// Categoria de imagem (era imageCategory em DashboardProductGrid.tsx:25-35).
export function imageCategory(p: Omit<StatusHumanoInput, "status"> & { status?: string }): "own" | "approved" | "review" | "generating" | "none" {
  if (hasOwnImages({ status: "", ...p })) return "own";
  const c = imageCounts(p.images, p.requiredPhotoCount ?? SLOTS_NECESSARIOS, p.imageSet);
  if (c.approved >= c.necessarios) return "approved";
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
  const requiredPhotoCount = p.imageSet === "moveis" ? 6 : p.requiredPhotoCount ?? SLOTS_NECESSARIOS;
  const img = imageCounts(p.images, requiredPhotoCount, p.imageSet);
  if (!own && img.generating > 0) return { text: `Gerando fotos (${img.generated}/${img.necessarios})`, tone: "info", group: "andamento" };

  if (p.status === "ai_approved" || p.status === "ready_to_export") {
    if (p.baseOnly) return { text: "Pronto para exportar", tone: "ok", group: "pronto" };
    // So "pronto" quando REALMENTE tem a quantidade exigida de fotos (aprovadas por IA, ou
    // proprias enviadas) - antes um produto sem foto NENHUMA (0 geradas/0
    // pendentes) caia direto aqui por engano, e o modo "minhas fotos" contava
    // como pronto so pelo toggle, mesmo sem nenhuma foto subida ainda.
    if (own) {
      const uploaded = ownImageCount(p.ownImages);
      if (uploaded < requiredPhotoCount) {
        return { text: `Suba suas fotos (${uploaded}/${requiredPhotoCount})`, tone: "warn", group: "revisar" };
      }
      return { text: "Pronto para exportar", tone: "ok", group: "pronto" };
    }
    if (img.approved < img.necessarios) {
      const text = p.imageSet === "moveis" || requiredPhotoCount <= SLOTS_NECESSARIOS
        ? img.generated > 0 ? `Fotos para aprovar (${img.generated}/${img.necessarios})` : "Fotos ainda não geradas"
        : img.pending > 0
          ? `Fotos para aprovar (${img.generated}/${img.necessarios})`
          : img.approved > 0
            ? `Fotos aprovadas (${img.approved}/${img.necessarios}) — faltam outras`
            : "Fotos ainda não geradas";
      return { text, tone: "warn", group: "revisar" };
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
