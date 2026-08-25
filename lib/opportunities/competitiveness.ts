// Junta as pecas do veredito de competitividade de UM produto da rodada:
//
//   dimensao da categoria -> cotacao oficial (comissao + frete) -> preco-alvo da
//   margem desejada  x  faixa de preco dos concorrentes mais vendidos
//
// Nada aqui e persistido: o veredito e calculado na leitura. Custo e comparaveis
// ja estao no banco; margem e um parametro da tela. Assim mudar a margem desejada
// nao exige recalcular nem invalidar nada gravado - e tambem nao exige migration.

import { calculateMlPricingScenario } from "@/lib/ml-pricing-scenarios";
import type { UiSellerReputation } from "@/lib/ml-pricing-context";
import { ensureDimensionForCategory, type CategoryDimension } from "./category-dimensions";
import { marketBand, TAMANHO_DA_FAIXA, type ComparableRow, type MarketBand } from "./market-band";
import { priceVerdict, type PriceVerdict } from "./price-verdict";

export type CompetitivenessInput = {
  cost: number | null;
  categoryId: string | null;
  comparables: readonly ComparableRow[];
  /** Nome do produto da planilha - habilita o filtro de comparabilidade. */
  nomeDoProduto?: string | null;
  desiredMarginPercent: number;
  taxPercent: number;
  /** Embalagem e afins, mesmo campo "Encargo extra R$" da simulacao. */
  extraFixedFee?: number;
  sellerReputation: UiSellerReputation;
  /** "gold_special" = Classico, "gold_pro" = Premium. Premium cobra mais comissao. */
  listingTypeId?: "gold_special" | "gold_pro";
  /**
   * true = o VENDEDOR paga o frete (anuncio com frete gratis).
   * Nao e so preferencia: acima do piso do ML o frete gratis e OBRIGATORIO, e
   * cotar como "comprador paga" nesse caso devolve cotacao indisponivel.
   */
  buyerFreeShipping?: boolean;
  /** Dimensao informada na mao, vence a da categoria (retentativa pontual). */
  dimensionOverride?: CategoryDimension | null;
  bandSize?: number;
};

export type CompetitivenessResult = {
  verdict: PriceVerdict | null;
  market: MarketBand;
  /** Dimensao usada na cotacao - a tela MOSTRA isso: erro de categoria fica visivel. */
  dimensionUsed: CategoryDimension | null;
  /** Chave do motivo quando nao houve veredito. Null = veredito emitido. */
  blockedBy: BlockedReason | null;
  /**
   * true quando o preco-alvo passou do piso do ML e a cotacao teve que ser
   * refeita com frete gratis. Nao e preferencia: acima do piso o frete gratis e
   * obrigatorio. A tela mostra, senao o numero muda de base em silencio.
   */
  freteGratisObrigatorio?: boolean;
  /**
   * Detalhe cru do bloqueio, quando existe. Hoje so a cotacao produz um: o
   * `missingContext` do motor de precificacao ("dimensoes ausentes", erro da API
   * do ML). Sem isso "Cotacao indisponivel" nao diz o que consertar.
   */
  detalheBloqueio?: string | null;
};

export type BlockedReason =
  | "custo_ausente"
  | "categoria_ausente"
  | "dimensao_nao_cadastrada"
  | "cotacao_indisponivel"
  | "sem_concorrente";

export async function evaluateCompetitiveness(
  input: CompetitivenessInput
): Promise<CompetitivenessResult> {
  const market = marketBand(input.comparables, input.bandSize ?? TAMANHO_DA_FAIXA, input.nomeDoProduto);
  const dimensionUsed = input.dimensionOverride ?? (await ensureDimensionForCategory(input.categoryId));

  const blocked = (blockedBy: BlockedReason, detalhe?: string | null): CompetitivenessResult => ({
    verdict: null,
    market,
    dimensionUsed,
    blockedBy,
    detalheBloqueio: detalhe ?? null
  });

  if (input.cost == null || !Number.isFinite(input.cost) || input.cost <= 0) {
    return blocked("custo_ausente");
  }
  if (!String(input.categoryId ?? "").trim()) return blocked("categoria_ausente");
  if (!dimensionUsed) return blocked("dimensao_nao_cadastrada");
  if (!market.summary || market.bandSize === 0) return blocked("sem_concorrente");

  // Preco inicial da convergencia: a mediana do mercado. Comecar perto do alvo
  // corta iteracoes (cada uma e uma cotacao paga em latencia, nao em dinheiro).
  const initialPrice = market.summary.median ?? input.cost * 2;

  const cotar = (freteGratis: boolean) =>
    calculateMlPricingScenario({
      categoryId: String(input.categoryId).trim(),
      listingTypeId: input.listingTypeId ?? "gold_special",
      initialPrice,
      cost: input.cost!,
      desiredMarginPercent: input.desiredMarginPercent,
      taxPercent: input.taxPercent,
      extraPercent: 0,
      extraFixedFee: input.extraFixedFee ?? 0,
      buyerFreeShipping: freteGratis,
      dimensions: dimensionUsed,
      sellerReputation: input.sellerReputation
    });

  // Comprador paga por padrao (produto barato de sourcing). Nao zera o custo de
  // envio do vendedor, so o deixa mais barato (ver lib/ml-pricing-scenarios).
  const freteGratisPedido = input.buyerFreeShipping ?? false;
  let scenario = await cotar(freteGratisPedido);

  // Acima do piso do ML o frete gratis e OBRIGATORIO, nao escolha - e cotar como
  // "comprador paga" nesse caso nao devolve cotacao nenhuma. Refazer com frete
  // gratis e a unica leitura correta do mesmo produto; devolver "cotacao
  // indisponivel" so escondia que ele e caro demais pra essa modalidade.
  let freteGratisObrigatorio = false;
  if (!freteGratisPedido && scenario.quoteConfidence !== "official" && scenario.mandatoryFreeShipping) {
    scenario = await cotar(true);
    freteGratisObrigatorio = scenario.quoteConfidence === "official";
  }

  // Sem cotacao oficial nao ha veredito - nao existe fallback local de frete, e
  // estimar aqui seria inventar o numero que decide a compra. Fica pra revisao,
  // com retentativa manual.
  if (scenario.suggestedPrice == null || scenario.quoteConfidence !== "official") {
    return blocked("cotacao_indisponivel", scenario.missingContext);
  }

  const verdict = priceVerdict({
    targetPrice: scenario.suggestedPrice,
    competitorPrices: market.listings.filter((l) => l.usedInBand).map((l) => l.price)
  });

  return { verdict, market, dimensionUsed, blockedBy: null, freteGratisObrigatorio };
}
