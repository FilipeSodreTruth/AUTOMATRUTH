// Veredito de competitividade: o preco que entrega a MINHA margem cabe no
// mercado dos anuncios que mais vendem?
//
// Compara o preco-alvo (o menor preco que ainda da a margem desejada, calculado
// por calculateMlPricingScenario com comissao + frete + imposto reais) contra a
// faixa de preco dos concorrentes mais vendidos.
//
// Regra de negocio (Filipe, 2026-08-20): "competitivo" e estar dentro da faixa de
// preco analisada, e abaixo do menor preco e um grau melhor - sao dois NIVEIS, nao
// duas condicoes alternativas (todo preco abaixo do minimo ja esta abaixo da
// mediana, entao como "OU" a segunda condicao nunca mudaria o resultado).

import { priceSummary, type PriceSummary } from "./decision";

export type VerdictTier =
  | "muito_competitivo"  // da pra ser o mais barato do mercado E bater a margem
  | "competitivo"        // cabe no miolo do mercado
  | "nao_competitivo"    // pra entrar no mercado teria que abrir mao de margem
  | "sem_dados";         // amostra insuficiente - NAO e o mesmo que "ruim"

export type PriceVerdict = {
  tier: VerdictTier;
  /** Menor preco que ainda entrega a margem desejada. */
  targetPrice: number;
  /** Estatistica dos concorrentes usados (mediana, quartis, outliers Tukey). */
  market: PriceSummary | null;
  /** Quanto o preco-alvo passa da mediana. Positivo = precisa baixar. */
  gapToMedian: number | null;
  gapPercent: number | null;
  /** Quantos concorrentes entraram na conta. */
  sampleSize: number;
  /** Chaves de motivo, traduzidas na UI (mesmo padrao de reason-labels). */
  reasons: string[];
};

// Abaixo disso a mediana e ruido: com 2 ou 3 anuncios um outlier vira "o mercado".
// Nao e chute fino - e so o piso onde a estatistica para de ser enganosa.
export const MIN_AMOSTRA = 5;

// Dispersao alta = os anuncios provavelmente nao sao o mesmo produto (busca ruim
// pelo nome da planilha). O veredito sai, mas marcado pra revisao humana.
const DISPERSAO_SUSPEITA = 1.5;

export function priceVerdict(input: {
  targetPrice: number;
  competitorPrices: readonly number[];
  manualSelection?: boolean;
}): PriceVerdict {
  const { targetPrice } = input;
  const precos = input.competitorPrices.filter(
    (preco) => Number.isFinite(preco) && preco > 0
  );

  if (precos.length < (input.manualSelection ? 1 : MIN_AMOSTRA)) {
    return {
      tier: "sem_dados",
      targetPrice,
      market: null,
      gapToMedian: null,
      gapPercent: null,
      sampleSize: precos.length,
      reasons: ["amostra:abaixo_do_minimo"]
    };
  }

  const market = priceSummary(precos);
  const { min, median, q1, q3 } = market;

  // priceSummary devolve tudo null quando nao consegue quantis. Defensivo: sem
  // mediana nao ha veredito, e chutar aqui seria pior que dizer "sem dados".
  if (min === null || median === null) {
    return {
      tier: "sem_dados",
      targetPrice,
      market,
      gapToMedian: null,
      gapPercent: null,
      sampleSize: precos.length,
      reasons: ["amostra:sem_estatistica"]
    };
  }

  const reasons: string[] = [];
  if (input.manualSelection && precos.length < MIN_AMOSTRA) reasons.push("amostra:manual_pequena");
  if (q1 !== null && q3 !== null && q1 > 0 && (q3 - q1) / median > DISPERSAO_SUSPEITA) {
    reasons.push("confianca:dispersao_alta");
  }
  if (market.observations.some((o) => o.isOutlier)) {
    reasons.push("confianca:tem_outlier");
  }

  const gapToMedian = round2(targetPrice - median);
  const gapPercent = round2((gapToMedian / median) * 100);

  let tier: VerdictTier;
  if (targetPrice <= min) {
    tier = "muito_competitivo";
    reasons.unshift("veredito:abaixo_do_menor_preco");
  } else if (targetPrice <= median) {
    tier = "competitivo";
    reasons.unshift("veredito:dentro_da_faixa");
  } else {
    tier = "nao_competitivo";
    reasons.unshift("veredito:acima_da_mediana");
  }

  return { tier, targetPrice, market, gapToMedian, gapPercent, sampleSize: precos.length, reasons };
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}
