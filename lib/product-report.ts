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

export const SEM_DONO = "(sem dono)";
const SLOTS_NECESSARIOS = 4;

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
    updatedAt: Date;
  }>;
  images: Array<{ status: string; updatedAt: Date }>;
};

export type FinalizedProduct = {
  id: string;
  projectId: string | null;
  projectName: string;
  createdAt: Date;
  finalizedAt: Date;
  durationMs: number;
  creditedEmail: string;
};

export type ProjectStat = {
  projectId: string | null;
  projectName: string;
  finalized: number;
  firstCreatedAt: Date;
  lastFinalizedAt: Date;
  spanMs: number; // do 1o produto importado a ultima finalizacao
  avgPerProductMs: number; // media de (finalizadoEm - importadoEm)
};

export type UserStat = { email: string; finalized: number };

export type ProductReport = {
  totalProducts: number;
  totalFinalized: number;
  byProject: ProjectStat[];
  byUser: UserStat[];
};

function ownImageCount(raw: string | null | undefined): number {
  return fromJsonString<string[]>(raw, []).filter((u) => typeof u === "string" && u.trim()).length;
}

// Analisa UM produto. Retorna null se nao estiver finalizado.
export function finalizeProduct(p: ReportProduct): FinalizedProduct | null {
  const approvedGen = p.aiGenerations.find(
    (g) => g.status === "ai_approved" && ((g.titleSeo || "").trim() || (g.descriptionHtml || "").trim())
  );
  if (!approvedGen) return null;

  const approvedImages = p.images.filter((i) => i.status === "approved");
  const temFotos = approvedImages.length >= SLOTS_NECESSARIOS || ownImageCount(p.ownImages) >= SLOTS_NECESSARIOS;
  if (!temFotos) return null;

  // finalizadoEm = ultimo instante entre a aprovacao do texto e a foto aprovada
  // mais recente. Historico (sem approvedAt) cai no updatedAt da geracao.
  const textStamp = approvedGen.approvedAt ?? approvedGen.updatedAt;
  const photoStamp = approvedImages.reduce<Date | null>((max, i) => (!max || i.updatedAt > max ? i.updatedAt : max), null);
  const finalizedAt = photoStamp && photoStamp > textStamp ? photoStamp : textStamp;

  return {
    id: p.id,
    projectId: p.projectId,
    projectName: p.projectName || "(sem projeto)",
    createdAt: p.createdAt,
    finalizedAt,
    durationMs: Math.max(0, finalizedAt.getTime() - p.createdAt.getTime()),
    creditedEmail: approvedGen.approvedByEmail?.trim() || SEM_DONO
  };
}

export function buildProductReport(products: ReportProduct[]): ProductReport {
  const finalized = products.map(finalizeProduct).filter((f): f is FinalizedProduct => f !== null);

  // Por projeto: contagem, primeiro import, ultima finalizacao, span e media.
  const proj = new Map<string, ProjectStat>();
  for (const f of finalized) {
    const key = f.projectId ?? `name:${f.projectName}`;
    const cur = proj.get(key);
    if (!cur) {
      proj.set(key, {
        projectId: f.projectId,
        projectName: f.projectName,
        finalized: 1,
        firstCreatedAt: f.createdAt,
        lastFinalizedAt: f.finalizedAt,
        spanMs: 0,
        avgPerProductMs: 0
      });
    } else {
      cur.finalized += 1;
      if (f.createdAt < cur.firstCreatedAt) cur.firstCreatedAt = f.createdAt;
      if (f.finalizedAt > cur.lastFinalizedAt) cur.lastFinalizedAt = f.finalizedAt;
    }
  }
  const byProject = [...proj.values()]
    .map((s) => {
      // Tempo total = do 1o import a ultima finalizacao (relogio de parede).
      const spanMs = Math.max(0, s.lastFinalizedAt.getTime() - s.firstCreatedAt.getTime());
      // Media por produto = throughput: tempo total / nº de produtos. NAO e a
      // media das latencias individuais — como o lote e importado junto, cada
      // latencia ~ o span inteiro, e a media daria quase o tempo total (errado).
      return { ...s, spanMs, avgPerProductMs: s.finalized ? Math.round(spanMs / s.finalized) : 0 };
    })
    .sort((a, b) => b.finalized - a.finalized);

  // Por usuario (quem aprovou o texto).
  const usr = new Map<string, number>();
  for (const f of finalized) usr.set(f.creditedEmail, (usr.get(f.creditedEmail) ?? 0) + 1);
  const byUser = [...usr.entries()]
    .map(([email, finalizedCount]) => ({ email, finalized: finalizedCount }))
    .sort((a, b) => b.finalized - a.finalized);

  return {
    totalProducts: products.length,
    totalFinalized: finalized.length,
    byProject,
    byUser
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
