// Parser/validador do payload que o agente de layout Nuvemshop manda
// (envia-gasto.js do repo robo-de-fotos-truthcommerce). Fica fora da rota de
// proposito: a rota so faz auth e grava, e a validacao - que e onde mora o
// risco, porque o corpo vem de fora - da pra testar sem banco nem HTTP.

export type LojaSpend = {
  loja: string;
  tokensTotal: number;
  tokensEntrada: number;
  tokensSaida: number;
  tokensCache: number;
  sessoes: number;
  turnos: number;
  inchadas: number;
};

export type LayoutSpendPayload = {
  maquina: string;
  usuario: string | null;
  conta: string | null;
  semanaInicio: Date;
  semanaResetaEm: Date;
  usadoPercent: number | null;
  janelaEstimada: boolean;
  lojas: LojaSpend[];
};

const MAX_LOJAS = 200; // uma maquina nao mexe em 200 lojas numa semana
const TEXTO = 200;

function texto(v: unknown, max = TEXTO): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t || null;
}

// Contagem de token: aceita so numero finito e nao negativo. Vem de fora, entao
// NaN/Infinity/negativo tem que morrer aqui - se passar, envenena todo somatorio
// da tela depois.
function contagem(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function inteiro(v: unknown): number {
  return Math.round(contagem(v));
}

function data(v: unknown): Date | null {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseLayoutSpend(body: unknown): { ok: true; dados: LayoutSpendPayload } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Corpo vazio ou invalido." };
  const b = body as Record<string, unknown>;

  const maquina = texto(b.maquina);
  if (!maquina) return { ok: false, error: "Informe 'maquina'." };

  const semana = (b.semana && typeof b.semana === "object" ? b.semana : {}) as Record<string, unknown>;
  const semanaInicio = data(semana.inicio);
  const semanaResetaEm = data(semana.reseta_em);
  if (!semanaInicio || !semanaResetaEm) {
    return { ok: false, error: "Informe 'semana.inicio' e 'semana.reseta_em' em ISO." };
  }
  if (semanaResetaEm <= semanaInicio) {
    return { ok: false, error: "'semana.reseta_em' precisa ser depois de 'semana.inicio'." };
  }

  const brutas = Array.isArray(b.lojas) ? b.lojas : null;
  if (!brutas || !brutas.length) return { ok: false, error: "Informe 'lojas' com pelo menos um item." };
  if (brutas.length > MAX_LOJAS) return { ok: false, error: `Maximo de ${MAX_LOJAS} lojas por envio.` };

  const lojas: LojaSpend[] = [];
  const vistas = new Set<string>();
  for (const item of brutas) {
    if (!item || typeof item !== "object") continue;
    const l = item as Record<string, unknown>;
    const loja = texto(l.loja);
    if (!loja) continue;
    // A chave unica e (maquina, semana, loja): loja repetida no mesmo envio faria
    // o upsert brigar consigo mesmo dentro da transacao. Fica a primeira.
    if (vistas.has(loja)) continue;
    vistas.add(loja);
    lojas.push({
      loja,
      tokensTotal: contagem(l.total),
      tokensEntrada: contagem(l.entrada),
      tokensSaida: contagem(l.saida),
      tokensCache: contagem(l.cache),
      sessoes: inteiro(l.sessoes),
      turnos: inteiro(l.turnos),
      inchadas: inteiro(l.inchadas),
    });
  }
  if (!lojas.length) return { ok: false, error: "Nenhuma loja valida no envio." };

  const pct = semana.usado_percent;
  const usadoPercent = typeof pct === "number" && Number.isFinite(pct) ? Math.min(Math.max(pct, 0), 100) : null;

  return {
    ok: true,
    dados: {
      maquina,
      usuario: texto(b.usuario),
      // a conta e o pool de cota compartilhado, nao a pessoa
      conta: texto(b.conta)?.toLowerCase() ?? null,
      semanaInicio,
      semanaResetaEm,
      usadoPercent,
      janelaEstimada: semana.estimada === true,
      lojas,
    },
  };
}
