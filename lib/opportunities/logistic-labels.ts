// Nomes de negocio para os tipos de logistica que o Mercado Livre usa no campo
// `first_shipping_logistic_type` (payload de telemetria da busca) e em
// `shipping.logistic_type` (API de itens de catalogo).
//
// Verificado numa busca real em 2026-08-20: fulfillment 37, cross_docking 20,
// xd_drop_off 2 num total de 60 anuncios.

export const LOGISTICA: Record<string, string> = {
  fulfillment: "Full",
  self_service: "Flex",
  cross_docking: "Coleta",
  drop_off: "Agência / Correios",
  xd_drop_off: "Agência",
  custom: "Combinado com o vendedor",
  not_specified: "Não informado"
};

/** Nome legivel, ou o proprio codigo quando o ML criar um tipo novo. */
export function logisticaLabel(tipo: string | null | undefined): string | null {
  const chave = String(tipo ?? "").trim();
  if (!chave) return null;
  return LOGISTICA[chave] ?? chave;
}

/** Contagem por tipo, para o resumo da rodada ("Full: 32, Coleta: 12"). */
export function contarLogistica(tipos: readonly (string | null | undefined)[]) {
  const contagem = new Map<string, number>();
  for (const tipo of tipos) {
    const label = logisticaLabel(tipo);
    if (!label) continue;
    contagem.set(label, (contagem.get(label) ?? 0) + 1);
  }
  return [...contagem.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, total]) => ({ label, total }));
}
