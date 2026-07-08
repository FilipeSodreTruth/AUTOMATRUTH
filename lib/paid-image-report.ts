// Agregacoes PURAS do ledger PaidImageLog para a aba Uso. Recebem linhas ja
// filtradas (permissao/periodo ficam na page) e devolvem grupos prontos p/ tabela.

export type PaidLogEntry = {
  teamId: string | null;
  teamName: string | null;
  userId: string | null;
  userEmail: string | null;
  costUsd: number;
};

export type PaidGroupRow = { key: string; label: string; images: number; costUsd: number; avgUsd: number };

export function summarizePaid(rows: PaidLogEntry[]): { images: number; costUsd: number; avgUsd: number } {
  const images = rows.length;
  const costUsd = rows.reduce((s, r) => s + r.costUsd, 0);
  return { images, costUsd, avgUsd: images ? costUsd / images : 0 };
}

export function groupPaid(rows: PaidLogEntry[], by: "team" | "user"): PaidGroupRow[] {
  const map = new Map<string, { key: string; label: string; images: number; costUsd: number }>();
  for (const r of rows) {
    const key = (by === "team" ? r.teamId : r.userId) ?? `sem-${by}`;
    const label = (by === "team" ? r.teamName : r.userEmail) ?? (by === "team" ? "(sem time)" : "(sem usuario)");
    const g = map.get(key) || { key, label, images: 0, costUsd: 0 };
    g.images += 1;
    g.costUsd += r.costUsd;
    map.set(key, g);
  }
  return [...map.values()]
    .map((g) => ({ ...g, avgUsd: g.images ? g.costUsd / g.images : 0 }))
    .sort((a, b) => b.costUsd - a.costUsd);
}
