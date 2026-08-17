// Relatorio de produtos: dado o conjunto de produtos (com texto + imagens),
// decide quais estao FINALIZADOS e agrega por projeto e por usuario.
//
// "Finalizado" (definicao do produto): tem descricao APROVADA (AiGeneration com
// status ai_approved) E 4 fotos aprovadas — ou 4+ fotos proprias no modo
// "ja tenho minhas fotos". Credito do produto = quem aprovou o texto
// (AiGeneration.approvedByEmail); historico sem esse dado cai em "(sem dono)".
//
// Funcao PURA (sem Prisma/React) para o page e os testes usarem a mesma regra.

import { fromJsonString } from "@/lib/json";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

export const SEM_DONO = "(sem dono)";
export const SLOTS_NECESSARIOS = 4;

export type ReportProduct = {
  id: string;
  projectId: string | null;
  projectName: string | null;
  createdAt: Date;
  updatedAt: Date;
  ownImages?: string | null; // JSON array de URLs (modo "minhas fotos")
  aiGenerations: Array<{
    status: string;
    titleSeo: string | null;
    descriptionHtml: string | null;
    approvedByEmail: string | null;
    approvedAt: Date | null;
    createdAt: Date; // quando a descricao foi GERADA (inicio do trabalho no produto)
    updatedAt: Date;
  }>;
  images: Array<{ slot: string; status: string; updatedAt: Date }>;
};

export type FinalizedProduct = {
  id: string;
  projectId: string | null;
  projectName: string;
  createdAt: Date; // import (para o span "tempo total" do projeto)
  workStartedAt: Date; // 1a descricao gerada (inicio do trabalho)
  finalizedAt: Date;
  processingMs: number; // finalizadoEm - workStartedAt = esforco real no produto
  creditedEmail: string;
};

export type ProjectStat = {
  projectId: string | null;
  projectName: string;
  imported: number; // TODOS os produtos base do projeto (nao so finalizados)
  finalized: number;
  pct: number; // finalizados / importados (%)
  spanMs: number; // tempo total: do 1o import a ultima finalizacao
  avgPerProductMs: number; // media/produto = tempo total / nº (1 produto a cada X)
};

export type UserStat = { email: string; finalized: number };
export type ProjectCount = { projectId: string | null; projectName: string; finalized: number };

export type ProductReport = {
  totalImported: number;
  totalFinalized: number;
  byProject: ProjectStat[];
};

export function ownImageCount(raw: string | null | undefined): number {
  return fromJsonString<string[]>(raw, []).filter((u) => typeof u === "string" && u.trim()).length;
}

// Analisa UM produto. Retorna null se nao estiver finalizado.
export function finalizeProduct(p: ReportProduct): FinalizedProduct | null {
  const approvedGen = p.aiGenerations.find(
    (g) => g.status === "ai_approved" && ((g.titleSeo || "").trim() || (g.descriptionHtml || "").trim())
  );
  if (!approvedGen) return null;

  // Conta os 4 principais e as fotos proprias extras ("extra-N") - so os slots
  // 5/6 de referencia visual (opcionais, nunca substituem os 4) ficam de fora.
  const approvedImages = p.images.filter(
    (i) => i.status === "approved" && !(REFERENCE_SLOTS as readonly string[]).includes(i.slot)
  );
  const temFotos = approvedImages.length >= SLOTS_NECESSARIOS || ownImageCount(p.ownImages) >= SLOTS_NECESSARIOS;
  if (!temFotos) return null;

  // finalizadoEm = ultimo instante entre a aprovacao do texto e a foto aprovada
  // mais recente. Historico (sem approvedAt) cai no updatedAt da geracao.
  const textStamp = approvedGen.approvedAt ?? approvedGen.updatedAt;
  const photoStamp = approvedImages.reduce<Date | null>((max, i) => (!max || i.updatedAt > max ? i.updatedAt : max), null);
  const finalizedAt = photoStamp && photoStamp > textStamp ? photoStamp : textStamp;

  // Inicio do trabalho = 1a descricao GERADA (menor createdAt das geracoes). NAO
  // usamos o import: o produto fica parado na fila por dias antes de alguem mexer,
  // e isso inflava a media (dava ~ o tempo total). O esforco real e daqui ate finalizar.
  const workStartedAt = p.aiGenerations.reduce<Date>(
    (min, g) => (g.createdAt < min ? g.createdAt : min),
    p.aiGenerations[0]?.createdAt ?? finalizedAt
  );

  return {
    id: p.id,
    projectId: p.projectId,
    projectName: p.projectName || "(sem projeto)",
    createdAt: p.createdAt,
    workStartedAt,
    finalizedAt,
    processingMs: Math.max(0, finalizedAt.getTime() - workStartedAt.getTime()),
    creditedEmail: approvedGen.approvedByEmail?.trim() || SEM_DONO
  };
}

// Lista os produtos finalizados (usada pelas visoes de produtividade por periodo).
export function listFinalized(products: ReportProduct[]): FinalizedProduct[] {
  return products.map(finalizeProduct).filter((f): f is FinalizedProduct => f !== null);
}

// Filtra os finalizados por periodo (finalizedAt >= sinceMs) e/ou por usuario.
export function filterFinalized(
  finalized: FinalizedProduct[],
  opts: { sinceMs?: number; email?: string } = {}
): FinalizedProduct[] {
  return finalized.filter(
    (f) =>
      (opts.sinceMs === undefined || f.finalizedAt.getTime() >= opts.sinceMs) &&
      (opts.email === undefined || f.creditedEmail === opts.email)
  );
}

// Contagem por usuario (quem aprovou o texto), maior primeiro.
export function tallyByUser(finalized: FinalizedProduct[]): UserStat[] {
  const m = new Map<string, number>();
  for (const f of finalized) m.set(f.creditedEmail, (m.get(f.creditedEmail) ?? 0) + 1);
  return [...m.entries()].map(([email, n]) => ({ email, finalized: n })).sort((a, b) => b.finalized - a.finalized);
}

// Contagem por projeto (para o foco em 1 usuario: ver os projetos dele).
export function tallyByProject(finalized: FinalizedProduct[]): ProjectCount[] {
  const m = new Map<string, ProjectCount>();
  for (const f of finalized) {
    const key = f.projectId ?? `name:${f.projectName}`;
    const cur = m.get(key);
    if (cur) cur.finalized += 1;
    else m.set(key, { projectId: f.projectId, projectName: f.projectName, finalized: 1 });
  }
  return [...m.values()].sort((a, b) => b.finalized - a.finalized);
}

export type ProjectTimeStat = {
  projectId: string | null;
  projectName: string;
  finalized: number;
  spanMs: number; // tempo total: 1o import -> ultima finalizacao (deste conjunto)
  avgPerProductMs: number; // media/produto = tempo total / nº
};

// Por projeto sobre UM conjunto de finalizados (ex.: os de um usuario): alem da
// contagem, o tempo total e a media/produto — os mesmos numeros da tabela geral.
export function projectTimeStats(finalized: FinalizedProduct[]): ProjectTimeStat[] {
  const groups = new Map<string, FinalizedProduct[]>();
  const meta = new Map<string, { projectId: string | null; projectName: string }>();
  for (const f of finalized) {
    const key = f.projectId ?? `name:${f.projectName}`;
    if (!groups.has(key)) {
      groups.set(key, []);
      meta.set(key, { projectId: f.projectId, projectName: f.projectName });
    }
    groups.get(key)!.push(f);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const firstImport = list.reduce((min, f) => Math.min(min, f.createdAt.getTime()), Infinity);
      const lastFinal = list.reduce((max, f) => Math.max(max, f.finalizedAt.getTime()), 0);
      const spanMs = Math.max(0, lastFinal - firstImport);
      return { ...meta.get(key)!, finalized: list.length, spanMs, avgPerProductMs: list.length ? Math.round(spanMs / list.length) : 0 };
    })
    .sort((a, b) => b.finalized - a.finalized);
}

// Relatorio ALL-TIME por projeto: importados (todos os produtos base), finalizados,
// %, tempo total e media/produto. Recebe TODOS os produtos base do projeto.
export function buildProductReport(products: ReportProduct[]): ProductReport {
  const proj = new Map<
    string,
    { projectId: string | null; projectName: string; imported: number; finalized: FinalizedProduct[] }
  >();
  for (const p of products) {
    const projectName = p.projectName || "(sem projeto)";
    const key = p.projectId ?? `name:${projectName}`;
    let entry = proj.get(key);
    if (!entry) {
      entry = { projectId: p.projectId, projectName, imported: 0, finalized: [] };
      proj.set(key, entry);
    }
    entry.imported += 1;
    const f = finalizeProduct(p);
    if (f) entry.finalized.push(f);
  }

  const byProject: ProjectStat[] = [...proj.values()]
    .map((e) => {
      const finalized = e.finalized.length;
      // Tempo total = do 1o import (entre os finalizados) a ultima finalizacao.
      const firstImport = e.finalized.reduce<number>((min, f) => Math.min(min, f.createdAt.getTime()), Infinity);
      const lastFinal = e.finalized.reduce<number>((max, f) => Math.max(max, f.finalizedAt.getTime()), 0);
      const spanMs = finalized ? Math.max(0, lastFinal - firstImport) : 0;
      return {
        projectId: e.projectId,
        projectName: e.projectName,
        imported: e.imported,
        finalized,
        pct: e.imported ? Math.round((finalized / e.imported) * 100) : 0,
        spanMs,
        // Media/produto = tempo total / nº = "saiu 1 produto a cada X".
        avgPerProductMs: finalized ? Math.round(spanMs / finalized) : 0
      };
    })
    .sort((a, b) => b.imported - a.imported);

  return {
    totalImported: products.length,
    totalFinalized: byProject.reduce((n, p) => n + p.finalized, 0),
    byProject
  };
}

// Formata uma duracao em ms como "2d 3h", "3h 20min" ou "12min". Para o relatorio.
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const min = Math.floor(ms / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}min`;
  return `${m}min`;
}
