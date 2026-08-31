// Agregacoes PURAS do ledger PaidImageLog para a aba Uso. Recebem linhas ja
// filtradas (permissao/periodo ficam na page) e devolvem grupos prontos p/ tabela.

export type PaidLogEntry = {
  teamId: string | null;
  teamName: string | null;
  userId: string | null;
  userEmail: string | null;
  projectId: string | null;
  projectName: string | null;
  productReviewId: string | null;
  createdAt: Date;
  costUsd: number;
};

export type PaidGroupRow = { key: string; label: string; images: number; costUsd: number; avgUsd: number };

export type PaidSummary = {
  images: number;
  costUsd: number;
  avgUsd: number;
  projetos: number;
  produtos: number;
  usdPorProduto: number;
};

// "produtos" conta ProductReview DISTINTO, nao chamada: um produto que gerou os
// dois cards (e eventuais regeracoes) conta uma vez. E o custo por produto ENTREGUE,
// que e a metrica que fecha com o preco cobrado do cliente.
export function summarizePaid(rows: PaidLogEntry[]): PaidSummary {
  const images = rows.length;
  const costUsd = rows.reduce((s, r) => s + r.costUsd, 0);
  const projetos = new Set(rows.map((r) => r.projectId).filter(Boolean)).size;
  const produtos = new Set(rows.map((r) => r.productReviewId).filter(Boolean)).size;
  return {
    images,
    costUsd,
    avgUsd: images ? costUsd / images : 0,
    projetos,
    produtos,
    usdPorProduto: produtos ? costUsd / produtos : 0,
  };
}

export type PaidGroupBy = "team" | "user" | "project";

const CAMPOS: Record<PaidGroupBy, { id: (r: PaidLogEntry) => string | null; nome: (r: PaidLogEntry) => string | null; vazio: string }> = {
  team: { id: (r) => r.teamId, nome: (r) => r.teamName, vazio: "(sem time)" },
  user: { id: (r) => r.userId, nome: (r) => r.userEmail, vazio: "(sem usuario)" },
  project: { id: (r) => r.projectId, nome: (r) => r.projectName, vazio: "(sem projeto)" },
};

export function groupPaid(rows: PaidLogEntry[], by: PaidGroupBy): PaidGroupRow[] {
  const campo = CAMPOS[by];
  const map = new Map<string, { key: string; label: string; images: number; costUsd: number }>();
  for (const r of rows) {
    const key = campo.id(r) ?? `sem-${by}`;
    const label = campo.nome(r) ?? campo.vazio;
    const g = map.get(key) || { key, label, images: 0, costUsd: 0 };
    g.images += 1;
    g.costUsd += r.costUsd;
    map.set(key, g);
  }
  return [...map.values()]
    .map((g) => ({ ...g, avgUsd: g.images ? g.costUsd / g.images : 0 }))
    .sort((a, b) => b.costUsd - a.costUsd);
}

// ---- serie temporal ----------------------------------------------------------

import { BRT_MS, inicioSemanaBrt } from "@/lib/semana";

export type PaidBucket = "day" | "week" | "month";
export type PaidPeriodRow = { key: string; label: string; images: number; costUsd: number };

// Agrupa por dia/semana/mes NO FUSO DE BRASILIA. Sem isso um lote que roda as 22h
// cai no dia seguinte (foi exatamente o que confundiu a conferencia com o painel
// da OpenAI, que mostra UTC).
export function bucketKeyBrt(d: Date, bucket: PaidBucket): string {
  const local = new Date(d.getTime() - BRT_MS);
  if (bucket === "month") return local.toISOString().slice(0, 7);
  // Semana comeca na segunda — mesma definicao de lib/semana (usada no relatorio).
  if (bucket === "week") return new Date(inicioSemanaBrt(d).getTime() - BRT_MS).toISOString().slice(0, 10);
  return local.toISOString().slice(0, 10);
}

function rotulo(key: string, bucket: PaidBucket): string {
  if (bucket === "month") {
    const [ano, mes] = key.split("-");
    return `${mes}/${ano}`;
  }
  const [, mes, dia] = key.split("-");
  return bucket === "week" ? `semana de ${dia}/${mes}` : `${dia}/${mes}`;
}

// Mais recente primeiro. Buckets sem geracao nao aparecem (nao inventa linha zerada).
export function groupPaidByPeriod(rows: PaidLogEntry[], bucket: PaidBucket): PaidPeriodRow[] {
  const map = new Map<string, PaidPeriodRow>();
  for (const r of rows) {
    const key = bucketKeyBrt(r.createdAt, bucket);
    const g = map.get(key) || { key, label: rotulo(key, bucket), images: 0, costUsd: 0 };
    g.images += 1;
    g.costUsd += r.costUsd;
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
}
