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
    createdAt: Date; // quando a descricao foi GERADA (inicio do trabalho no produto)
    updatedAt: Date;
  }>;
  images: Array<{ status: string; updatedAt: Date }>;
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
  finalized: number;
  firstCreatedAt: Date;
  lastFinalizedAt: Date;
  spanMs: number; // tempo total: do 1o import a ultima finalizacao (inclui fila)
  paceMs: number; // ritmo: 1 produto a cada X = spanMs / nº (fecha com o total)
  avgPerProductMs: number; // esteira: vida media de 1 produto (gerar descricao -> finalizar)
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

export function buildProductReport(products: ReportProduct[]): ProductReport {
  const finalized = products.map(finalizeProduct).filter((f): f is FinalizedProduct => f !== null);

  // Por projeto: contagem, primeiro import, ultima finalizacao, span e media.
  const proj = new Map<string, ProjectStat & { procSum: number }>();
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
        paceMs: 0,
        avgPerProductMs: 0,
        procSum: f.processingMs
      });
    } else {
      cur.finalized += 1;
      if (f.createdAt < cur.firstCreatedAt) cur.firstCreatedAt = f.createdAt;
      if (f.finalizedAt > cur.lastFinalizedAt) cur.lastFinalizedAt = f.finalizedAt;
      cur.procSum += f.processingMs;
    }
  }
  const byProject = [...proj.values()]
    .map(({ procSum, ...s }) => {
      // Tempo total = do 1o import a ultima finalizacao (relogio de parede, inclui fila).
      const spanMs = Math.max(0, s.lastFinalizedAt.getTime() - s.firstCreatedAt.getTime());
      return {
        ...s,
        spanMs,
        // Ritmo (1 a cada) = cadencia de saida: tempo total / nº. Fecha com o total
        // (ritmo × nº = tempo total). Como o trabalho e PARALELO, isto NAO e a
        // duracao de um produto — e a frequencia com que saem prontos.
        paceMs: s.finalized ? Math.round(spanMs / s.finalized) : 0,
        // Esteira = vida media de 1 produto: media de (finalizado - descricao gerada).
        // Por ser paralelo, a soma das esteiras >> tempo total (elas se sobrepoem).
        avgPerProductMs: s.finalized ? Math.round(procSum / s.finalized) : 0
      };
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
