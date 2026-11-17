// Relatorio de produtos: dado o conjunto de produtos (com texto + imagens),
// decide quais estao FINALIZADOS e agrega por projeto e por usuario.
//
// "Finalizado" (definicao do produto): tem descricao APROVADA (AiGeneration com
// status ai_approved) E a quantidade de fotos exigida pelo projeto aprovadas —
// ou a mesma quantidade de fotos proprias no modo
// "ja tenho minhas fotos". Credito do produto = quem aprovou o texto
// (AiGeneration.approvedByEmail); historico sem esse dado cai em "(sem dono)".
//
// Funcao PURA (sem Prisma/React) para o page e os testes usarem a mesma regra.

import { fromJsonString } from "@/lib/json";
import type { Janela } from "@/lib/semana";
import { countsAsRequiredPhoto } from "@/lib/image-roles";

export const SEM_DONO = "(sem dono)";
export const SLOTS_NECESSARIOS = 4;

export type ReportProduct = {
  id: string;
  projectId: string | null;
  projectName: string | null;
  imageSet?: string;
  requiredPhotoCount?: number | null;
  baseOnly?: boolean | null;
  ownerEmail?: string | null; // dono do PROJETO (diferente de quem executou)
  createdAt: Date;
  updatedAt: Date;
  ownImages?: string | null; // JSON array de URLs (modo "minhas fotos")
  aiGenerations: Array<{
    // Vem calculado do banco (TRIM em titleSeo/descriptionHtml). NAO trazer o
    // descriptionHtml inteiro so pra testar se esta vazio: sao 7,4 MB por carga
    // do relatorio, 65% do tempo da consulta. Ver o segundo query em app/relatorios.
    hasContent: boolean;
    status: string;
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
  ownerEmail: string | null;
  imported: number; // TODOS os produtos base do projeto (nao so finalizados)
  deleted: number; // quantos desses ja foram apagados (vem do ledger)
  finalized: number; // acumulado, vida toda do projeto
  pct: number; // finalizados / importados (%) — a barra de progresso do projeto
  lastActivityAt: Date | null; // ultima vez que alguem mexeu em algo do projeto
  // O que foi feito DENTRO do periodo filtrado, e o mesmo no periodo anterior de
  // igual duracao (semana passada x esta semana). Sem filtro, "anterior" fica 0.
  cadastros: number; // produtos finalizados no periodo
  fotos: number; // fotos aprovadas no periodo
  cadastrosAnterior: number;
  fotosAnterior: number;
};

// Produto JA APAGADO, vindo do ledger DeletedProductLog. Entra no relatorio com o
// mesmo peso de um vivo: some em "importados" e, se wasFinalized, em "finalizados".
export type DeletedProduct = {
  projectId: string | null;
  projectName: string | null;
  ownerEmail?: string | null;
  wasFinalized: boolean;
  finalizedAt: Date | null;
  workStartedAt: Date | null;
  importedAt: Date | null;
  creditedEmail: string | null;
  deletedAt: Date;
};

export type UserStat = { email: string; finalized: number };
// Por pessoa numa janela: quanto fez, em quantos projetos distintos, e o mesmo
// numero na janela anterior (pra seta de comparacao).
export type PersonStat = {
  email: string;
  cadastros: number;
  projetos: number;
  cadastrosAnterior: number;
};
export type ProjectCount = { projectId: string | null; projectName: string; finalized: number };

export type ProductReport = {
  totalImported: number;
  totalFinalized: number;
  byProject: ProjectStat[];
};

export function ownImageCount(raw: string | null | undefined): number {
  return fromJsonString<string[]>(raw, []).filter((u) => typeof u === "string" && u.trim()).length;
}

// "A geracao tem texto?" — regra unica. Quem carrega UM produto usa isto; o
// relatorio, que carrega milhares, tem o GEMEO EM SQL em app/relatorios/page.tsx
// (COALESCE(TRIM(...)) <> ''), porque trazer o HTML inteiro so pra este teste
// custava 7,4 MB por carga. Mudou a regra aqui? Mude la tambem.
export function hasCopyContent(titleSeo: string | null, descriptionHtml: string | null): boolean {
  return Boolean((titleSeo || "").trim() || (descriptionHtml || "").trim());
}

// Analisa UM produto. Retorna null se nao estiver finalizado.
export function finalizeProduct(p: ReportProduct): FinalizedProduct | null {
  const approvedGen = p.aiGenerations.find((g) => g.status === "ai_approved" && g.hasContent);
  if (!approvedGen) return null;

  const requiredPhotoCount = p.imageSet === "moveis" ? 6 : p.requiredPhotoCount ?? SLOTS_NECESSARIOS;
  // Slots principais, referencias IA (5/6) e uploads extra contam. A tabela de
  // medidas e excluida por countsAsRequiredPhoto.
  const approvedImages = p.images.filter((i) => i.status === "approved" && countsAsRequiredPhoto(i.slot, requiredPhotoCount, p.imageSet));
  // Móveis e projetos antigos reduzem a meta ao descartar. Metas maiores de
  // Padrão/Roupa seguem exigindo referência ou upload extra.
  const descartadas = p.images.filter((i) => i.status === "discarded" && countsAsRequiredPhoto(i.slot, requiredPhotoCount, p.imageSet)).length;
  const necessarios = Math.max(1, requiredPhotoCount - (p.imageSet === "moveis" || requiredPhotoCount === SLOTS_NECESSARIOS ? descartadas : 0));
  const temFotos = approvedImages.length >= necessarios || ownImageCount(p.ownImages) >= requiredPhotoCount;
  if (!p.baseOnly && !temFotos) return null;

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

// Converte uma linha do ledger em FinalizedProduct, pra apagado e vivo entrarem
// nas MESMAS agregacoes (ranking por usuario, tempo por projeto, etc).
// null = nao estava finalizado quando foi apagado.
export function deletedToFinalized(d: DeletedProduct): FinalizedProduct | null {
  if (!d.wasFinalized) return null;
  const finalizedAt = d.finalizedAt ?? d.deletedAt;
  const workStartedAt = d.workStartedAt ?? d.importedAt ?? finalizedAt;
  return {
    id: `deleted:${d.projectId ?? "?"}:${finalizedAt.getTime()}`,
    projectId: d.projectId,
    projectName: d.projectName || "(sem projeto)",
    createdAt: d.importedAt ?? finalizedAt,
    workStartedAt,
    finalizedAt,
    processingMs: Math.max(0, finalizedAt.getTime() - workStartedAt.getTime()),
    creditedEmail: d.creditedEmail?.trim() || SEM_DONO
  };
}

// Fotos APROVADAS de um produto cuja aprovacao caiu na janela [de, ate).
// Referencias IA contam nas fotos aprovadas; a tabela de medidas permanece excluida.
export function approvedPhotosInWindow(p: ReportProduct, de: number, ate: number): number {
  return p.images.filter(
    (i) =>
      i.status === "approved" &&
      countsAsRequiredPhoto(i.slot, p.requiredPhotoCount ?? SLOTS_NECESSARIOS, p.imageSet) &&
      i.updatedAt.getTime() >= de &&
      i.updatedAt.getTime() < ate
  ).length;
}

// Lista os produtos finalizados (usada pelas visoes de produtividade por periodo).
export function listFinalized(products: ReportProduct[]): FinalizedProduct[] {
  return products.map(finalizeProduct).filter((f): f is FinalizedProduct => f !== null);
}

// Filtra os finalizados por periodo (finalizedAt >= sinceMs) e/ou por usuario.
export function filterFinalized(
  finalized: FinalizedProduct[],
  opts: { sinceMs?: number; janela?: Janela; email?: string } = {}
): FinalizedProduct[] {
  return finalized.filter(
    (f) =>
      (opts.sinceMs === undefined || f.finalizedAt.getTime() >= opts.sinceMs) &&
      (opts.janela === undefined ||
        (f.finalizedAt >= opts.janela.de && f.finalizedAt < opts.janela.ate)) &&
      (opts.email === undefined || f.creditedEmail === opts.email)
  );
}

// Ranking de pessoas numa janela, com quantos PROJETOS distintos cada uma tocou
// e o total da janela anterior pra comparacao. Maior primeiro.
export function tallyByPerson(
  janela: FinalizedProduct[],
  anterior: FinalizedProduct[] = []
): PersonStat[] {
  const atual = new Map<string, { cadastros: number; projetos: Set<string> }>();
  for (const f of janela) {
    const a = atual.get(f.creditedEmail) ?? { cadastros: 0, projetos: new Set<string>() };
    a.cadastros += 1;
    a.projetos.add(f.projectId ?? `name:${f.projectName}`);
    atual.set(f.creditedEmail, a);
  }
  const antes = new Map<string, number>();
  for (const f of anterior) antes.set(f.creditedEmail, (antes.get(f.creditedEmail) ?? 0) + 1);

  return [...atual.entries()]
    .map(([email, a]) => ({
      email,
      cadastros: a.cadastros,
      projetos: a.projetos.size,
      cadastrosAnterior: antes.get(email) ?? 0,
    }))
    .sort((a, b) => b.cadastros - a.cadastros);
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

// Relatorio ALL-TIME por projeto: importados (todos os produtos base), finalizados,
// %, tempo total e media/produto. Recebe TODOS os produtos base do projeto.
// Ultima vez que ALGUEM MEXEU no produto: import, geracao de texto ou foto.
// Nao e a mesma coisa que "finalizou" — um projeto pode ter trabalho a semana
// inteira e nenhuma finalizacao, e e justamente esse que precisa aparecer.
export function lastActivityAt(p: ReportProduct): Date {
  let max = p.updatedAt > p.createdAt ? p.updatedAt : p.createdAt;
  for (const g of p.aiGenerations) {
    if (g.createdAt > max) max = g.createdAt;
    if (g.updatedAt > max) max = g.updatedAt;
  }
  for (const i of p.images) if (i.updatedAt > max) max = i.updatedAt;
  return max;
}

// Relatorio por projeto. Com `sinceMs`, a LISTA fica so com os projetos que tiveram
// ATIVIDADE no periodo (nao os que finalizaram: ver lastActivityAt) — mas os numeros
// de cada linha continuam acumulados, porque "importados" e "%" so fazem sentido
// na vida toda do projeto. O que e do periodo vem em `finalizedInPeriod`.
export function buildProductReport(
  products: ReportProduct[],
  opts: { janela?: Janela; janelaAnterior?: Janela; deleted?: DeletedProduct[] } = {}
): ProductReport {
  const temJanela = Boolean(opts.janela);
  const de = opts.janela ? opts.janela.de.getTime() : 0;
  const ate = opts.janela ? opts.janela.ate.getTime() : Number.MAX_SAFE_INTEGER;
  const dePrev = opts.janelaAnterior ? opts.janelaAnterior.de.getTime() : 0;
  const atePrev = opts.janelaAnterior ? opts.janelaAnterior.ate.getTime() : 0;
  const proj = new Map<
    string,
    {
      projectId: string | null;
      projectName: string;
      ownerEmail: string | null;
      imported: number;
      deleted: number;
      finalized: FinalizedProduct[];
      lastActivityAt: Date | null;
      fotos: number;
      fotosAnterior: number;
    }
  >();
  const chaveDe = (projectId: string | null, projectName: string) => projectId ?? `name:${projectName}`;
  for (const p of products) {
    const projectName = p.projectName || "(sem projeto)";
    const key = p.projectId ?? `name:${projectName}`;
    let entry = proj.get(key);
    if (!entry) {
      entry = { projectId: p.projectId, projectName, ownerEmail: p.ownerEmail ?? null, imported: 0, deleted: 0, finalized: [], lastActivityAt: null, fotos: 0, fotosAnterior: 0 };
      proj.set(key, entry);
    }
    if (!entry.ownerEmail && p.ownerEmail) entry.ownerEmail = p.ownerEmail;
    entry.imported += 1;
    const atividade = lastActivityAt(p);
    if (!entry.lastActivityAt || atividade > entry.lastActivityAt) entry.lastActivityAt = atividade;
    entry.fotos += approvedPhotosInWindow(p, de, ate);
    if (opts.janelaAnterior) entry.fotosAnterior += approvedPhotosInWindow(p, dePrev, atePrev);
    const f = finalizeProduct(p);
    if (f) entry.finalized.push(f);
  }

  // Produtos ja apagados: entram no projeto que existia na epoca. Se o projeto so
  // teve produtos apagados, a linha nasce aqui — senao o trabalho sumiria da tela.
  // Apagado nao tem foto (o cascade levou junto), so cadastro.
  for (const d of opts.deleted ?? []) {
    const projectName = d.projectName || "(sem projeto)";
    const key = chaveDe(d.projectId, projectName);
    let entry = proj.get(key);
    if (!entry) {
      entry = { projectId: d.projectId, projectName, ownerEmail: d.ownerEmail ?? null, imported: 0, deleted: 0, finalized: [], lastActivityAt: null, fotos: 0, fotosAnterior: 0 };
      proj.set(key, entry);
    }
    if (!entry.ownerEmail && d.ownerEmail) entry.ownerEmail = d.ownerEmail;
    entry.imported += 1;
    entry.deleted += 1;
    const atividade = d.finalizedAt ?? d.deletedAt;
    if (!entry.lastActivityAt || atividade > entry.lastActivityAt) entry.lastActivityAt = atividade;
    const f = deletedToFinalized(d);
    if (f) entry.finalized.push(f);
  }

  const byProject: ProjectStat[] = [...proj.values()]
    // Com janela, so os projetos em que MEXERAM nela (nao os que finalizaram).
    .filter((e) => {
      if (!temJanela) return true;
      const t = e.lastActivityAt?.getTime() ?? 0;
      return t >= de && t < ate;
    })
    .map((e) => {
      const finalized = e.finalized.length;
      const noIntervalo = (ini: number, fim: number) =>
        e.finalized.filter((f) => f.finalizedAt.getTime() >= ini && f.finalizedAt.getTime() < fim).length;
      return {
        projectId: e.projectId,
        projectName: e.projectName,
        ownerEmail: e.ownerEmail,
        imported: e.imported,
        deleted: e.deleted,
        finalized,
        pct: e.imported ? Math.round((finalized / e.imported) * 100) : 0,
        lastActivityAt: e.lastActivityAt,
        cadastros: temJanela ? noIntervalo(de, ate) : finalized,
        fotos: e.fotos,
        cadastrosAnterior: opts.janelaAnterior ? noIntervalo(dePrev, atePrev) : 0,
        fotosAnterior: e.fotosAnterior
      };
    })
    // Com periodo, quem mais produziu vem primeiro; sem periodo, o maior projeto.
    .sort((a, b) => (temJanela ? b.cadastros - a.cadastros || b.imported - a.imported : b.imported - a.imported));

  return {
    // Totais do topo continuam da BASE INTEIRA, nao do recorte de periodo: sao o
    // estado do sistema, e mudar isso com o filtro tornaria "% do importado" falso.
    totalImported: products.length + (opts.deleted?.length ?? 0),
    totalFinalized: [...proj.values()].reduce((n, e) => n + e.finalized.length, 0),
    byProject
  };
}
