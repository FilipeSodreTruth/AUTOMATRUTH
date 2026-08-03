export const OPPORTUNITY_REASON_LABELS: Readonly<Record<string, string>> = {
  "demand:confirmed_specific_official_signal": "Sinal oficial específico confirmado",
  "demand:related_official_signal_with_differences": "Sinal oficial relacionado, com diferenças para o produto",
  "demand:no_specific_official_signal_found": "Nenhum sinal oficial específico foi encontrado",
  "competition:at_least_three_indicators": "Concorrência avaliada com pelo menos três indicadores",
  "competition:fewer_than_three_indicators": "Menos de três indicadores de concorrência disponíveis",
  "competition:alert:top3_seller_share": "Os três vendedores mais recorrentes concentram os anúncios da amostra",
  "competition:alert:sponsored_share": "Alta presença de anúncios patrocinados",
  "competition:alert:catalog_share": "Alta presença de anúncios de catálogo",
  "competition:alert:compressed_prices": "Faixa de preços concentrada",
  "competition:alert:full_or_free_shipping_share": "Alta presença de frete grátis ou Full",
  "competition:missing_indicator:top3SellerShare": "Não foi possível calcular a recorrência dos três vendedores na amostra",
  "competition:missing_indicator:sponsoredShare": "Não foi possível calcular a presença de anúncios patrocinados",
  "competition:missing_indicator:catalogShare": "Não foi possível calcular a presença de anúncios de catálogo",
  "competition:missing_indicator:priceIqrMedianRatio": "Não houve preços válidos suficientes para calcular a compressão da faixa",
  "competition:missing_indicator:fullOrFreeShippingShare": "Não foi possível calcular a presença de frete grátis ou Full",
  "confidence:confirmed_context_consistent_queries_and_at_least_15_comparables": "Contexto confirmado, consultas consistentes e pelo menos 15 comparáveis",
  "confidence:8_to_14_comparables_or_limited_query_divergence": "Entre 8 e 14 comparáveis ou divergência limitada entre consultas",
  "confidence:low_due_to_sample_or_ambiguous_context": "Confiança baixa por amostra insuficiente ou contexto ambíguo",
  "confidence:low_due_to_competition_indicator_coverage": "Confiança baixa por cobertura insuficiente dos indicadores de concorrência",
  "matrix:official_source_unavailable_or_partial": "Fonte oficial ausente ou parcial",
  "matrix:unresolved_query_divergence": "Divergência entre consultas ainda não resolvida",
  "matrix:fewer_than_three_competition_indicators": "Menos de três indicadores de concorrência disponíveis",
  "matrix:low_confidence_blocks_automatic_recommendation": "Confiança baixa impede recomendação automática",
  "conclusion:inconclusive": "Evidências insuficientes para uma conclusão",
  "conclusion:interesting_market_with_ambiguous_product_attributes": "Mercado interessante, mas os atributos do produto estão ambíguos",
  "conclusion:strong_demand_with_competitive_space": "Demanda forte com espaço competitivo",
  "conclusion:small_test_matrix_match": "Evidências recomendam um teste em lote pequeno",
  "conclusion:insufficient_evidence_with_high_competition": "Evidência insuficiente e concorrência alta",
  "conclusion:no_pilot_matrix_match": "O produto não atende às condições da matriz do piloto"
};

export function opportunityReasonLabel(code: string): string {
  return OPPORTUNITY_REASON_LABELS[code] ?? `Código não reconhecido: ${code}`;
}

export function parseOpportunityReasonCodes(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    const candidates = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { reasons?: unknown }).reasons)
        ? (parsed as { reasons: unknown[] }).reasons
        : [];
    return candidates.filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  } catch {
    return [];
  }
}
