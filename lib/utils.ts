import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function parseBrazilianNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const clean = value.replace(/[^\d,.-]/g, "");
  const hasComma = clean.includes(",");
  const hasDot = clean.includes(".");
  const normalized = hasComma
    ? clean.replace(/\./g, "").replace(",", ".")
    : hasDot && /^\d+\.\d{1,2}$/.test(clean)
      ? clean
      : clean.replace(/\./g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseInteger(value: unknown): number | null {
  const parsed = parseBrazilianNumber(value);
  return parsed === null ? null : Math.trunc(parsed);
}

export function normalizeName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// Detecta se um link e da Shopee (dominios shopee.* e encurtador shp.ee).
export function isShopeeUrl(url: unknown): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  return /(?:^|\/\/|\.)shopee\.[a-z]|(?:^|\.)shp\.ee(?:\/|$)/i.test(url);
}

export function money(value?: number | null) {
  if (typeof value !== "number") return "Sem preco";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

export function shortDate(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value));
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value ? [value] : [];
}

export function confidenceLabel(value?: string | null) {
  if (value === "alta" || value === "high") return "Alta";
  if (value === "media" || value === "medium") return "Media";
  if (value === "baixa" || value === "low") return "Baixa";
  if (value === "sem_lookup") return "Sem lookup";
  return "Indefinida";
}

export function productStatusLabel(status: string) {
  const labels: Record<string, string> = {
    pending_review: "Pendente",
    reviewing: "Em revisao",
    confirmed: "Confirmado",
    visual_reference: "Apoio visual",
    partial_reference: "Uso parcial",
    manual_source: "Fonte manual",
    ignored_ml: "ML ignorado",
    variation_no_ml: "Variação",
    ai_pending: "Gerando texto",
    ai_generated: "Texto gerado",
    ai_approved: "Texto aprovado",
    ai_rejected: "Texto reprovado",
    ready_to_export: "Pronto para exportar",
    exported: "Exportado",
    export_error: "Erro exportacao",
    prohibited: "Proibido"
  };
  return labels[status] ?? status;
}
