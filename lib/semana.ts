// Semana de CALENDARIO (segunda a domingo) no fuso de Brasilia.
//
// "Ultimos 7 dias" e uma janela deslizante e nao responde "quanto foi feito na
// semana 1 de agosto?". Aqui a semana tem borda fixa: comeca segunda 00:00 BRT e
// termina na segunda seguinte 00:00 BRT (fim exclusivo).
//
// ponytail: fuso fixo UTC-3. O Brasil nao tem horario de verao desde 2019; se
// voltar, trocar por Intl.DateTimeFormat com timeZone "America/Sao_Paulo".
export const BRT_MS = 3 * 3_600_000;

export type Janela = { de: Date; ate: Date };

export type SemanaCalendario = Janela & {
  chave: string; // "2026-08-17" (a segunda), usada na URL
  numero: number; // 1..5 dentro do mes
  rotulo: string; // "03–09/08"
};

// Data "local BRT" representada como UTC, pra poder usar os getters UTC sem
// depender do fuso da maquina que roda o servidor.
const paraBrt = (d: Date) => new Date(d.getTime() - BRT_MS);
const deBrt = (d: Date) => new Date(d.getTime() + BRT_MS);

// Segunda-feira 00:00 BRT da semana que contem `d`, devolvida em UTC real.
export function inicioSemanaBrt(d: Date): Date {
  const local = paraBrt(d);
  const desdeSegunda = (local.getUTCDay() + 6) % 7; // domingo(0) -> 6
  const segundaLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - desdeSegunda);
  return deBrt(new Date(segundaLocal));
}

export function chaveSemana(inicio: Date): string {
  return paraBrt(inicio).toISOString().slice(0, 10);
}

const dm = (d: Date) => {
  const l = paraBrt(d);
  return `${String(l.getUTCDate()).padStart(2, "0")}/${String(l.getUTCMonth() + 1).padStart(2, "0")}`;
};

// Todas as semanas de calendario que TOCAM o mes (a primeira pode comecar no mes
// anterior e a ultima terminar no seguinte - e assim que semana de calendario
// funciona; cortar no dia 1 daria uma "semana" de 2 dias).
export function semanasDoMes(ano: number, mes1a12: number): SemanaCalendario[] {
  const primeiroDia = deBrt(new Date(Date.UTC(ano, mes1a12 - 1, 1)));
  const ultimoDia = deBrt(new Date(Date.UTC(ano, mes1a12, 0)));
  const semanas: SemanaCalendario[] = [];
  let cursor = inicioSemanaBrt(primeiroDia);
  let n = 1;
  while (cursor <= ultimoDia) {
    const ate = new Date(cursor.getTime() + 7 * 86_400_000);
    semanas.push({
      de: cursor,
      ate,
      chave: chaveSemana(cursor),
      numero: n,
      rotulo: `${dm(cursor)}–${dm(new Date(ate.getTime() - 86_400_000))}`,
    });
    cursor = ate;
    n += 1;
  }
  return semanas;
}

// O mes inteiro como uma janela (do dia 1 00:00 BRT ao dia 1 do mes seguinte).
export function janelaDoMes(ano: number, mes1a12: number): Janela {
  return {
    de: deBrt(new Date(Date.UTC(ano, mes1a12 - 1, 1))),
    ate: deBrt(new Date(Date.UTC(ano, mes1a12, 1))),
  };
}

export function mesAnterior(ano: number, mes1a12: number): { ano: number; mes: number } {
  return mes1a12 === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes1a12 - 1 };
}

export function mesSeguinte(ano: number, mes1a12: number): { ano: number; mes: number } {
  return mes1a12 === 12 ? { ano: ano + 1, mes: 1 } : { ano, mes: mes1a12 + 1 };
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeDoMes = (mes1a12: number) => MESES[mes1a12 - 1] ?? "";

// Semana de calendario ANTERIOR a uma janela de semana.
export function semanaAnterior(j: Janela): Janela {
  return { de: new Date(j.de.getTime() - 7 * 86_400_000), ate: j.de };
}
