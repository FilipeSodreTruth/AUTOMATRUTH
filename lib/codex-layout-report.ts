// Agrega o consumo do agente de layout Nuvemshop para a aba "Layout" de /usage.
// Sem acesso a banco de proposito - recebe as linhas e devolve o que a tela
// mostra, entao da pra testar a regra sem subir Prisma.

export type LayoutSpendRow = {
  maquina: string;
  usuario: string | null;
  conta: string | null;
  loja: string;
  semanaInicio: Date;
  semanaResetaEm: Date;
  janelaEstimada: boolean;
  usadoPercent: number | null;
  tokensTotal: number;
  sessoes: number;
  turnos: number;
  inchadas: number;
  updatedAt: Date;
};

export type LayoutLoja = { loja: string; tokens: number; sessoes: number; turnos: number; inchadas: number };
export type LayoutMaquina = {
  maquina: string;
  usuario: string | null;
  tokens: number;
  sessoes: number;
  inchadas: number;
  ultimoEnvio: Date;
  lojas: LayoutLoja[];
};
export type LayoutConta = {
  conta: string;
  usadoPercent: number | null;
  resetaEm: Date | null;
  janelaEstimada: boolean;
  tokens: number;
  sessoes: number;
  maquinas: LayoutMaquina[];
};

export type LayoutResumo = {
  semanaInicio: Date | null;
  contas: LayoutConta[];
  totalTokens: number;
  totalSessoes: number;
  totalLojas: number;
};

const SEM_CONTA = "(conta não identificada)";

// A janela vigente e a MAIOR semanaInicio presente: a tela responde "como esta a
// semana agora", nao historico. Maquina que ficou desligada e mandou so a semana
// passada some da lista - e o certo, o gasto dela nao esta na cota atual.
export function buildLayoutResumo(rows: LayoutSpendRow[], agora = new Date()): LayoutResumo {
  // A maquina pode reenviar um snapshot atrasado depois do reset. O horario do
  // reset e a fonte para decidir se aquela linha ainda pertence a janela viva;
  // usar so a maior semanaInicio mantinha a semana encerrada na tela.
  const vigentes = rows.filter(
    (r) => r.semanaResetaEm > agora || (r.janelaEstimada && r.updatedAt.getTime() >= agora.getTime() - 36 * 60 * 60 * 1000)
  );
  if (!vigentes.length) {
    return { semanaInicio: null, contas: [], totalTokens: 0, totalSessoes: 0, totalLojas: 0 };
  }

  const semanaInicio = vigentes.reduce<Date>((max, r) => (r.semanaInicio > max ? r.semanaInicio : max), vigentes[0].semanaInicio);
  const atuais = vigentes.filter((r) => r.semanaInicio.getTime() === semanaInicio.getTime());

  const porConta = new Map<string, LayoutConta>();
  const lojasDistintas = new Set<string>();

  for (const r of atuais) {
    lojasDistintas.add(r.loja);
    const chaveConta = r.conta || SEM_CONTA;
    let conta = porConta.get(chaveConta);
    if (!conta) {
      conta = { conta: chaveConta, usadoPercent: null, resetaEm: null, janelaEstimada: r.janelaEstimada, tokens: 0, sessoes: 0, maquinas: [] };
      porConta.set(chaveConta, conta);
    } else {
      conta.janelaEstimada = conta.janelaEstimada && r.janelaEstimada;
    }

    // usadoPercent e da CONTA inteira (cota compartilhada), entao NAO se soma
    // entre maquinas: cada uma manda o mesmo numero. Fica o maior, que e o
    // snapshot mais recente que alguem viu.
    if (r.usadoPercent !== null && (conta.usadoPercent === null || r.usadoPercent > conta.usadoPercent)) {
      conta.usadoPercent = r.usadoPercent;
      conta.resetaEm = r.semanaResetaEm;
    }
    conta.tokens += r.tokensTotal;
    conta.sessoes += r.sessoes;

    let maquina = conta.maquinas.find((m) => m.maquina === r.maquina);
    if (!maquina) {
      maquina = { maquina: r.maquina, usuario: r.usuario, tokens: 0, sessoes: 0, inchadas: 0, ultimoEnvio: r.updatedAt, lojas: [] };
      conta.maquinas.push(maquina);
    }
    maquina.tokens += r.tokensTotal;
    maquina.sessoes += r.sessoes;
    maquina.inchadas += r.inchadas;
    if (r.updatedAt > maquina.ultimoEnvio) maquina.ultimoEnvio = r.updatedAt;
    maquina.lojas.push({ loja: r.loja, tokens: r.tokensTotal, sessoes: r.sessoes, turnos: r.turnos, inchadas: r.inchadas });
  }

  const contas = [...porConta.values()].sort((a, b) => b.tokens - a.tokens);
  for (const c of contas) {
    c.maquinas.sort((a, b) => b.tokens - a.tokens);
    for (const m of c.maquinas) m.lojas.sort((a, b) => b.tokens - a.tokens);
  }

  return {
    semanaInicio,
    contas,
    totalTokens: contas.reduce((s, c) => s + c.tokens, 0),
    totalSessoes: contas.reduce((s, c) => s + c.sessoes, 0),
    totalLojas: lojasDistintas.size,
  };
}
