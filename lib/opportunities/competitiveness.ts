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
import { priceVerdict, type PriceVerdict, type VerdictTier } from "./price-verdict";

// Os quatro cenarios de anuncio do Mercado Livre. Rodam em PARALELO sobre a
// mesma faixa de mercado - a faixa nao depende da modalidade, so do que o robo
// capturou. Medido em 2026-08-25: 19s por produto para os quatro, contra ~15s
// para um. O gargalo e a convergencia do preco, nao a quantidade de cenarios.
export const CENARIOS = [
  { chave: "classico_comprador", listingTypeId: "gold_special", buyerFreeShipping: false },
  { chave: "classico_gratis", listingTypeId: "gold_special", buyerFreeShipping: true },
  { chave: "premium_comprador", listingTypeId: "gold_pro", buyerFreeShipping: false },
  { chave: "premium_gratis", listingTypeId: "gold_pro", buyerFreeShipping: true }
] as const;

export type ChaveCenario = (typeof CENARIOS)[number]["chave"];

export type CenarioAvaliado = {
  /** Menor preco que ainda entrega a margem nesta modalidade. */
  precoAlvo: number | null;
  veredito: VerdictTier | null;
  motivos: string[];
  /** Diagnostico do motor de preco quando nao houve cotacao. */
  indisponivelPor: string | null;
  /**
   * O ML exige frete gratis neste preco. E o UNICO motivo que autoriza o topo a
   * cair no cenario de frete gratis - sem esse discriminador qualquer falha da
   * cotacao virava "frete gratis obrigatorio" e o produto saia competitivo com o
   * preco do cenario errado.
   */
  exigeFreteGratis: boolean;
};

const CENARIO_VAZIO: CenarioAvaliado = {
  precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null, exigeFreteGratis: false
};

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
  /** Dimensao informada na mao, vence a da categoria (retentativa pontual). */
  dimensionOverride?: CategoryDimension | null;
  bandSize?: number;
  manualSelection?: boolean;
};

export type CompetitivenessResult = {
  verdict: PriceVerdict | null;
  market: MarketBand;
  /** Dimensao usada na cotacao - a tela MOSTRA isso: erro de categoria fica visivel. */
  dimensionUsed: CategoryDimension | null;
  /** Chave do motivo quando nao houve veredito. Null = veredito emitido. */
  blockedBy: BlockedReason | null;
  /** Os quatro cenarios, sempre presentes - vazios quando o produto nem chegou a cotar. */
  cenarios: Record<ChaveCenario, CenarioAvaliado>;
  /**
   * Qual cenario alimentou `verdict`/`precoAlvo`. E o base, exceto quando o ML
   * torna o frete gratis obrigatorio naquele preco - ai o base nao existe e o
   * topo cai no "Classico com frete gratis". Null = nenhum cotou.
   */
  cenarioUsado: ChaveCenario | null;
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
  const market = marketBand(input.comparables, input.bandSize ?? TAMANHO_DA_FAIXA, input.nomeDoProduto, input.manualSelection);
  const dimensionUsed = input.dimensionOverride ?? (await ensureDimensionForCategory(input.categoryId));

  const cenariosVazios = () =>
    Object.fromEntries(CENARIOS.map((c) => [c.chave, { ...CENARIO_VAZIO }])) as Record<ChaveCenario, CenarioAvaliado>;

  const blocked = (blockedBy: BlockedReason, detalhe?: string | null): CompetitivenessResult => ({
    verdict: null,
    market,
    dimensionUsed,
    blockedBy,
    detalheBloqueio: detalhe ?? null,
    cenarios: cenariosVazios(),
    cenarioUsado: null
  });

  if (input.cost == null || !Number.isFinite(input.cost) || input.cost <= 0) {
    return blocked("custo_ausente");
  }
  if (!String(input.categoryId ?? "").trim()) return blocked("categoria_ausente");
  if (!dimensionUsed) return blocked("dimensao_nao_cadastrada");
  if ((!market.summary || market.bandSize === 0) && !input.manualSelection) return blocked("sem_concorrente");

  // Preco inicial da convergencia: a mediana do mercado. Comecar perto do alvo
  // corta iteracoes (cada uma e uma cotacao paga em latencia, nao em dinheiro).
  const initialPrice = market.summary?.median ?? input.cost * 2;

  const precosDaFaixa = market.listings.filter((l) => l.usedInBand).map((l) => l.price);

  const avaliados = await Promise.all(
    CENARIOS.map(async (cenario): Promise<[ChaveCenario, CenarioAvaliado]> => {
      const scenario = await calculateMlPricingScenario({
        categoryId: String(input.categoryId).trim(),
        listingTypeId: cenario.listingTypeId,
        initialPrice,
        cost: input.cost!,
        desiredMarginPercent: input.desiredMarginPercent,
        taxPercent: input.taxPercent,
        extraPercent: 0,
        extraFixedFee: input.extraFixedFee ?? 0,
        buyerFreeShipping: cenario.buyerFreeShipping,
        dimensions: dimensionUsed,
        sellerReputation: input.sellerReputation
      });

      // Sem cotacao oficial nao ha veredito - nao existe fallback local de frete,
      // e estimar aqui seria inventar o numero que decide a compra.
      if (scenario.suggestedPrice == null || scenario.quoteConfidence !== "official") {
        return [cenario.chave, {
          ...CENARIO_VAZIO,
          indisponivelPor: scenario.missingContext ?? null,
          exigeFreteGratis: scenario.mandatoryFreeShipping === true
        }];
      }

      const v = precosDaFaixa.length
        ? priceVerdict({ targetPrice: scenario.suggestedPrice, competitorPrices: precosDaFaixa, manualSelection: input.manualSelection })
        : null;
      return [cenario.chave, {
        precoAlvo: scenario.suggestedPrice,
        veredito: v?.tier ?? null,
        motivos: v?.reasons ?? [],
        indisponivelPor: null,
        exigeFreteGratis: scenario.mandatoryFreeShipping === true
      }];
    })
  );

  const cenarios = Object.fromEntries(avaliados) as Record<ChaveCenario, CenarioAvaliado>;

  // O custo ainda pode ser cotado sem concorrentes. Preservamos a cotacao
  // atualizada para que uma nova selecao volte a comparar sem outro recalculo.
  if (market.bandSize === 0) return { ...blocked("sem_concorrente"), cenarios };

  // O topo do resultado e o cenario BASE. Cair no "Classico com frete gratis" so
  // e leitura correta do MESMO produto quando o ML tornou o frete gratis
  // obrigatorio naquele preco. Qualquer outra falha da cotacao base (erro da API,
  // falta de convergencia) e pendencia de revisao - promover o cenario de frete
  // gratis ali entregaria um preco mais alto rotulado com um motivo que nao
  // aconteceu.
  const cenarioUsado: ChaveCenario | null =
    cenarios.classico_comprador.precoAlvo != null ? "classico_comprador"
    : cenarios.classico_comprador.exigeFreteGratis && cenarios.classico_gratis.precoAlvo != null ? "classico_gratis"
    : null;

  if (!cenarioUsado) {
    return {
      ...blocked("cotacao_indisponivel", cenarios.classico_comprador.indisponivelPor),
      cenarios
    };
  }

  const verdict = priceVerdict({
    targetPrice: cenarios[cenarioUsado].precoAlvo!,
    competitorPrices: precosDaFaixa,
    manualSelection: input.manualSelection
  });

  return { verdict, market, dimensionUsed, blockedBy: null, cenarios, cenarioUsado };
}
