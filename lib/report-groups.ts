// Grupos do RELATORIO (Baguais / Alpha / Diretoria / Suporte). ATENCAO: sao
// diferentes dos "times" de chave OpenAI (Team: GODS, ALPHA I/II, BAGUAIS I/II),
// que servem so pro worker de imagens. Aqui e agrupamento de PESSOAS por nome
// (User.name), definido manualmente pela diretoria.

import type { FinalizedProduct } from "@/lib/product-report";

export const REPORT_GROUPS: Record<string, string[]> = {
  Baguais: ["Pedro", "BTT", "Bona", "Brasil", "Rodolfo", "Kirsch"],
  Alpha: ["Sofré", "Marcelo", "João Larcerda", "Samir", "Silva", "Arthur"],
  Diretoria: ["Admin", "Cleber", "Danuza", "Master", "BEJOTA", "Vitor"],
  Suporte: ["Lucas Suporte", "Eduardo Suporte", "Chaparro"]
};

export const GROUP_NAMES = Object.keys(REPORT_GROUPS);
export const SEM_GRUPO = "Sem grupo";

// Normaliza nome pra casar ignorando acento/caixa/espaco ("João Larcerda" == "joao larcerda").
function norm(s: string): string {
  return s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
}

export type GroupResolution = {
  emailToGroup: Map<string, string>; // email do usuario -> grupo
  groupToEmails: Map<string, string[]>; // grupo -> emails dos membros
};

// Resolve os grupos a partir dos usuarios do banco (email + name). Casa pelo NOME.
export function resolveGroups(users: Array<{ email: string; name: string | null }>): GroupResolution {
  const nameToGroup = new Map<string, string>();
  for (const [group, names] of Object.entries(REPORT_GROUPS)) {
    for (const n of names) nameToGroup.set(norm(n), group);
  }
  const emailToGroup = new Map<string, string>();
  const groupToEmails = new Map<string, string[]>();
  for (const u of users) {
    const g = u.name ? nameToGroup.get(norm(u.name)) : undefined;
    if (!g) continue;
    emailToGroup.set(u.email, g);
    groupToEmails.set(g, [...(groupToEmails.get(g) ?? []), u.email]);
  }
  return { emailToGroup, groupToEmails };
}

export type GroupStat = { group: string; finalized: number };

// Total de finalizados por grupo. Sempre inclui os 4 grupos (mesmo zerados) +
// "Sem grupo" quando houver credito de quem nao esta em nenhum (ex.: "(sem dono)").
export function tallyByGroup(finalized: FinalizedProduct[], emailToGroup: Map<string, string>): GroupStat[] {
  const counts = new Map<string, number>(GROUP_NAMES.map((g) => [g, 0]));
  let semGrupo = 0;
  for (const f of finalized) {
    const g = emailToGroup.get(f.creditedEmail);
    if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
    else semGrupo += 1;
  }
  const rows: GroupStat[] = GROUP_NAMES.map((g) => ({ group: g, finalized: counts.get(g) ?? 0 }));
  if (semGrupo) rows.push({ group: SEM_GRUPO, finalized: semGrupo });
  return rows.sort((a, b) => b.finalized - a.finalized);
}
