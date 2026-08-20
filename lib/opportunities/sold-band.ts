// Vendas do card da busca do Mercado Livre.
//
// A API nao entrega vendas (o `/sites/MLB/search` e 403 pra esta aplicacao e
// nenhum endpoint liberado traz `sold_quantity`), entao o numero vem do texto do
// card capturado pelo navegador. E sempre uma FAIXA, nunca exato: o ML publica
// "+5mil vendidos", nao "5.247 vendidos". Guardamos o PISO da faixa e tratamos o
// dado como ordem de grandeza - serve pra ordenar e agrupar, nunca pra somar e
// apresentar como total de mercado.

export type SoldBand = {
  /** Piso da faixa: "+5mil vendidos" -> 5000. Nunca o valor real, que e >= este. */
  floor: number;
  /** true quando o texto tinha "+" - o valor real esta acima do piso. */
  approximate: boolean;
  /** Trecho que originou o numero, para auditoria da captura. */
  source: string;
};

// "mil" e o unico multiplicador que o ML usa no card ("+5mil", "+10mil", "+100mil").
const MULTIPLICADORES: Record<string, number> = { mil: 1_000, mi: 1_000_000 };

// Aceita "+5mil vendidos", "+100 vendidos", "1 vendido", "10.000+ vendidos".
// O "+" pode vir antes (padrao do ML) ou depois (padrao de algumas ferramentas).
const PADRAO = /(\+)?\s*(\d+(?:[.,]\d+)?)\s*(mil|mi)?\s*(\+)?\s*vendid/i;

export function parseSoldBand(text: string | null | undefined): SoldBand | null {
  const valor = String(text ?? "");
  const m = PADRAO.exec(valor);
  if (!m) return null;

  const [, maisAntes, numero, unidade, maisDepois] = m;
  // "1.234" e separador de milhar em pt-BR; "1,5" (usado em "1,5mil") e decimal.
  const normalizado = Number(numero.replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(normalizado) || normalizado < 0) return null;

  const fator = unidade ? MULTIPLICADORES[unidade.toLowerCase()] ?? 1 : 1;
  return {
    floor: Math.round(normalizado * fator),
    approximate: Boolean(maisAntes || maisDepois),
    source: m[0].trim()
  };
}

// Os N cards de MAIOR faixa de vendas. Empate dentro da mesma faixa e o caso
// COMUM, nao a excecao: "+5mil" nao distingue 5.001 de 9.999. Nesses empates a
// ordem de captura (posicao na busca) desempata, que e a ordem que o proprio ML
// julgou mais relevante - inventar outro criterio seria fabricar precisao que o
// dado nao tem.
export function topBySold<T>(
  cards: readonly T[],
  ler: (card: T) => { sold: SoldBand | null; position: number },
  limite: number
): T[] {
  if (limite <= 0) return [];
  return [...cards]
    .map((card, indice) => ({ card, ...ler(card), indice }))
    // Card sem faixa de vendas legivel fica FORA: incluir com 0 o empurraria pro
    // fim da lista silenciosamente, e a ausencia do dado nao e prova de que
    // vendeu pouco. Melhor amostra menor e honesta.
    .filter((entrada) => entrada.sold !== null)
    .sort((a, b) => (b.sold!.floor - a.sold!.floor) || (a.position - b.position) || (a.indice - b.indice))
    .slice(0, limite)
    .map((entrada) => entrada.card);
}
