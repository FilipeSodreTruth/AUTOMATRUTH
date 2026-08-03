import { describe, expect, it } from "vitest";
import {
  evaluateCompetition,
  evaluateConfidence,
  evaluateDemand,
  evaluateOpportunity,
  priceSummary,
  type OpportunityEvaluationInput
} from "@/lib/opportunities/decision";

function comparable(
  index: number,
  overrides: Partial<OpportunityEvaluationInput["comparables"][number]> = {}
): OpportunityEvaluationInput["comparables"][number] {
  return {
    included: true,
    price: 50 + index * 10,
    sellerId: `seller-${index}`,
    sponsored: index < 6,
    catalogListing: false,
    fullShipping: false,
    freeShipping: false,
    ...overrides
  };
}

function comparables(
  count: number,
  overrides: (index: number) => Partial<OpportunityEvaluationInput["comparables"][number]> = () => ({})
) {
  return Array.from({ length: count }, (_, index) => comparable(index, overrides(index)));
}

const strongDemandMediumCompetition: OpportunityEvaluationInput = {
  comparables: comparables(15),
  officialEvidence: {
    highlightsStatus: "available",
    trendsStatus: "available",
    highlights: [{ position: 1, match: "highly_comparable", comparabilityConfirmed: true }],
    trends: []
  },
  profileStatus: {
    categoryStatus: "confirmed",
    photoStatus: "confirmed",
    queryConsistency: "consistent",
    attributesAmbiguous: false
  }
};

describe("priceSummary", () => {
  it("calcula quartis por interpolacao linear e mantem outliers marcados", () => {
    expect(priceSummary([79, 89, 99, 109, 499])).toEqual({
      min: 79,
      median: 99,
      q1: 89,
      q3: 109,
      max: 499,
      observations: [
        { value: 79, isOutlier: false },
        { value: 89, isOutlier: false },
        { value: 99, isOutlier: false },
        { value: 109, isOutlier: false },
        { value: 499, isOutlier: true }
      ],
      outlierRule: "tukey_1_5_iqr"
    });
  });

  it("interpola limites fracionarios e representa amostra vazia sem inventar faixa", () => {
    expect(priceSummary([1, 2, 3, 4])).toMatchObject({ median: 2.5, q1: 1.75, q3: 3.25 });
    expect(priceSummary([])).toEqual({
      min: null,
      median: null,
      q1: null,
      q3: null,
      max: null,
      observations: [],
      outlierRule: "tukey_1_5_iqr"
    });
  });
});

describe("evaluateCompetition", () => {
  it.each([
    ["top 3 vendedores em 60%", { top3SellerShare: 0.6 }, "top3_seller_share"],
    ["patrocinados em 40%", { sponsoredShare: 0.4 }, "sponsored_share"],
    ["catalogo em 60%", { catalogShare: 0.6 }, "catalog_share"],
    ["IQR/mediana em 15% com 15 precos", { priceIqrMedianRatio: 0.15, validPriceCount: 15 }, "compressed_prices"],
    ["Full ou frete gratis em 70%", { fullOrFreeShippingShare: 0.7 }, "full_or_free_shipping_share"]
  ] as const)("dispara o limite inclusivo de %s", (_name, indicator, alert) => {
    expect(evaluateCompetition({ ...indicator, availableIndicators: 5 })).toMatchObject({
      level: "medium",
      alerts: [alert]
    });
  });

  it.each([
    [{ top3SellerShare: 0.599 }, []],
    [{ sponsoredShare: 0.399 }, []],
    [{ catalogShare: 0.599 }, []],
    [{ priceIqrMedianRatio: 0.15, validPriceCount: 14 }, []],
    [{ fullOrFreeShippingShare: 0.699 }, []]
  ] as const)("nao dispara abaixo do limite: %j", (indicator, alerts) => {
    expect(evaluateCompetition({ ...indicator, availableIndicators: 5 }).alerts).toEqual(alerts);
  });

  it("classifica dois alertas como alta e um alerta como media", () => {
    expect(evaluateCompetition({
      top3SellerShare: 0.65,
      sponsoredShare: 0.45,
      availableIndicators: 5
    }).level).toBe("high");
    expect(evaluateCompetition({ sponsoredShare: 0.45, availableIndicators: 5 }).level).toBe("medium");
  });

  it("marca cobertura menor que tres indicadores como baixa e bloqueia automacao", () => {
    expect(evaluateCompetition({
      sponsoredShare: 0.8,
      catalogShare: 0.8,
      availableIndicators: 2
    })).toMatchObject({
      level: "high",
      indicatorConfidence: "low",
      automaticRecommendationAllowed: false
    });
  });

  it("ignora contagem declarada que nao corresponde aos indicadores realmente presentes", () => {
    expect(evaluateCompetition({
      sponsoredShare: 0.8,
      catalogShare: 0.8,
      availableIndicators: 5
    })).toMatchObject({
      availableIndicators: 2,
      indicatorConfidence: "low",
      automaticRecommendationAllowed: false,
      missingIndicators: ["top3SellerShare", "priceIqrMedianRatio", "fullOrFreeShippingShare"]
    });
  });

  it("mantem IQR/mediana acima de 100% como indicador calculavel sem alerta", () => {
    expect(evaluateCompetition({ priceIqrMedianRatio: 1.2, validPriceCount: 15 })).toMatchObject({
      level: "low",
      alerts: [],
      availableIndicators: 1,
      indicators: { priceIqrMedianRatio: 1.2 }
    });
  });
});

describe("evaluateConfidence", () => {
  it.each([
    [7, true, true, true, "low"],
    [8, true, true, true, "medium"],
    [14, true, true, true, "medium"],
    [15, true, true, true, "high"],
    [15, false, true, true, "low"],
    [15, true, false, true, "low"],
    [15, true, true, false, "low"]
  ] as const)(
    "%i comparaveis, categoria=%s, foto=%s, consultas=%s => %s",
    (validComparables, categoryConfirmed, photoConfirmed, queriesAgree, expected) => {
      expect(evaluateConfidence({
        validComparables,
        categoryConfirmed,
        photoConfirmed,
        queriesAgree
      })).toBe(expected);
    }
  );

  it("reduz amostra grande com divergencia limitada para media e resultados misturados para baixa", () => {
    expect(evaluateConfidence({
      validComparables: 15,
      categoryConfirmed: true,
      photoConfirmed: true,
      queriesAgree: false,
      limitedDivergence: true
    })).toBe("medium");
    expect(evaluateConfidence({
      validComparables: 15,
      categoryConfirmed: true,
      photoConfirmed: true,
      queriesAgree: true,
      mixedResults: true
    })).toBe("low");
  });
});

describe("evaluateDemand", () => {
  it.each([
    [
      "ranking oficial top-20 altamente comparavel e confirmado",
      { highlights: [{ position: 20, match: "highly_comparable", comparabilityConfirmed: true }], trends: [] },
      "strong"
    ],
    [
      "termo especifico de tendencia altamente comparavel e confirmado",
      { highlights: [], trends: [{ specificTerm: true, match: "highly_comparable", comparabilityConfirmed: true }] },
      "strong"
    ],
    [
      "peca proxima com diferencas relevantes",
      { highlights: [{ position: 3, match: "related_with_differences", comparabilityConfirmed: true }], trends: [] },
      "moderate"
    ],
    [
      "termo oficial proximo com diferencas relevantes",
      { highlights: [], trends: [{ specificTerm: false, match: "related_with_differences", comparabilityConfirmed: true }] },
      "moderate"
    ],
    [
      "ranking fora do top-20",
      { highlights: [{ position: 21, match: "highly_comparable", comparabilityConfirmed: true }], trends: [] },
      "insufficient"
    ],
    [
      "comparabilidade forte nao confirmada",
      { highlights: [{ position: 1, match: "highly_comparable", comparabilityConfirmed: false }], trends: [] },
      "insufficient"
    ],
    ["nenhuma evidencia", { highlights: [], trends: [] }, "insufficient"]
  ] as const)("classifica %s como %s", (_name, evidence, expected) => {
    expect(evaluateDemand(evidence)).toBe(expected);
  });

  it("nao usa quantidade, reviews, posicao patrocinada ou sponsored como demanda", () => {
    expect(evaluateDemand({
      highlights: [],
      trends: [],
      competitorCount: 10_000,
      reviews: 500_000,
      sponsoredPosition: 1,
      sponsored: true
    } as never)).toBe("insufficient");
  });
});

describe("evaluateOpportunity", () => {
  it.each([
    ["forte + pressao media", strongDemandMediumCompetition, "investigate_first"],
    [
      "moderada + espaco competitivo",
      {
        ...strongDemandMediumCompetition,
        comparables: comparables(15, () => ({ sponsored: false })),
        officialEvidence: {
          ...strongDemandMediumCompetition.officialEvidence,
          highlights: [{ position: 4, match: "related_with_differences" as const, comparabilityConfirmed: true }]
        }
      },
      "small_batch_test"
    ],
    [
      "forte + pressao alta",
      {
        ...strongDemandMediumCompetition,
        comparables: comparables(15, () => ({ sponsored: true, catalogListing: true }))
      },
      "small_batch_test"
    ],
    [
      "mercado interessante + atributo ambiguo",
      {
        ...strongDemandMediumCompetition,
        profileStatus: { ...strongDemandMediumCompetition.profileStatus, attributesAmbiguous: true }
      },
      "request_information"
    ],
    [
      "evidencia insuficiente + pressao alta",
      {
        ...strongDemandMediumCompetition,
        comparables: comparables(15, () => ({ sponsored: true, catalogListing: true })),
        officialEvidence: { ...strongDemandMediumCompetition.officialEvidence, highlights: [] }
      },
      "do_not_prioritize"
    ]
  ] as const)("aplica a matriz para %s", (_name, input, conclusion) => {
    expect(evaluateOpportunity(input)).toMatchObject({ conclusion });
  });

  it("torna inconclusiva uma avaliacao com somente 7 comparaveis", () => {
    expect(evaluateOpportunity({
      ...strongDemandMediumCompetition,
      comparables: comparables(7)
    })).toMatchObject({ confidence: "low", conclusion: "inconclusive" });
  });

  it("torna inconclusiva fonte indisponivel mesmo com outro sinal forte", () => {
    expect(evaluateOpportunity({
      ...strongDemandMediumCompetition,
      officialEvidence: { ...strongDemandMediumCompetition.officialEvidence, trendsStatus: "unavailable" }
    })).toMatchObject({ demandLevel: "strong", conclusion: "inconclusive" });
  });

  it("torna inconclusiva pressao com menos de tres indicadores calculaveis", () => {
    expect(evaluateOpportunity({
      ...strongDemandMediumCompetition,
      comparables: comparables(15, () => ({
        price: null,
        sellerId: null,
        sponsored: true,
        catalogListing: true,
        fullShipping: null,
        freeShipping: null
      }))
    })).toMatchObject({
      competitionLevel: "high",
      confidence: "low",
      conclusion: "inconclusive",
      reasons: expect.arrayContaining([
        "competition:fewer_than_three_indicators",
        "confidence:low_due_to_competition_indicator_coverage",
        "matrix:low_confidence_blocks_automatic_recommendation",
        "matrix:fewer_than_three_competition_indicators"
      ]),
      conclusionReasons: {
        inputs: {
          competitionIndicators: {
            missingIndicators: ["top3SellerShare", "priceIqrMedianRatio", "fullOrFreeShippingShare"]
          }
        },
        reasons: expect.arrayContaining([
          "confidence:low_due_to_competition_indicator_coverage",
          "competition:missing_indicator:top3SellerShare",
          "competition:missing_indicator:priceIqrMedianRatio",
          "competition:missing_indicator:fullOrFreeShippingShare"
        ])
      }
    });
  });

  it("preserva pedido de informacoes com atributos ambiguos e cobertura competitiva suficiente", () => {
    expect(evaluateOpportunity({
      ...strongDemandMediumCompetition,
      profileStatus: { ...strongDemandMediumCompetition.profileStatus, attributesAmbiguous: true }
    })).toMatchObject({
      confidence: "high",
      conclusion: "request_information",
      conclusionReasons: { inputs: { competitionIndicators: { availableIndicators: 5 } } }
    });
  });

  it("usa somente included=true em estatistica, pressao e confianca", () => {
    const excluded = comparables(30, () => ({
      included: false,
      price: 1,
      sellerId: "dominant",
      sponsored: true,
      catalogListing: true,
      fullShipping: true,
      freeShipping: true
    }));
    const decision = evaluateOpportunity({
      ...strongDemandMediumCompetition,
      comparables: [...strongDemandMediumCompetition.comparables, ...excluded]
    });

    expect(decision).toMatchObject({
      confidence: "high",
      competitionLevel: "medium",
      price: { min: 50, max: 190 },
      conclusionReasons: { inputs: { approvedComparableCount: 15 } }
    });
  });

  it("nao calcula participacao de patrocinados sobre cobertura parcial da amostra", () => {
    const decision = evaluateOpportunity({
      ...strongDemandMediumCompetition,
      comparables: comparables(15, (index) => ({ sponsored: index < 6 ? true : null }))
    });

    expect(decision).toMatchObject({
      competitionLevel: "low",
      conclusionReasons: {
        inputs: {
          competitionIndicators: {
            sponsoredShare: null,
            availableIndicators: 4
          }
        }
      }
    });
  });

  it("nao aumenta cobertura quando patrocinio visual foi normalizado para unknown", () => {
    const decision = evaluateOpportunity({
      ...strongDemandMediumCompetition,
      comparables: comparables(15, () => ({ sponsored: null }))
    });

    expect(decision.conclusionReasons.inputs.competitionIndicators).toMatchObject({
      sponsoredShare: null,
      availableIndicators: 4,
      missingIndicators: ["sponsoredShare"]
    });
  });

  it("registra policy, entradas, regras e razoes em ordem deterministica sem score financeiro", () => {
    const first = evaluateOpportunity(strongDemandMediumCompetition);
    const second = evaluateOpportunity({
      ...strongDemandMediumCompetition,
      comparables: [...strongDemandMediumCompetition.comparables].reverse(),
      officialEvidence: {
        ...strongDemandMediumCompetition.officialEvidence,
        highlights: [...strongDemandMediumCompetition.officialEvidence.highlights].reverse()
      }
    });

    expect(second).toEqual(first);
    expect(first).toMatchObject({
      policyVersion: "pilot-v1",
      score: null,
      conclusionReasons: {
        policyVersion: "pilot-v1",
        inputs: expect.objectContaining({ approvedComparableCount: 15 }),
        rules: expect.any(Array),
        reasons: first.reasons
      }
    });
    expect(first.conclusionReasons.rules.length).toBeGreaterThan(0);
    expect(JSON.stringify(first)).not.toMatch(/receita|vendas estimadas|aprovacao financeira/i);
  });
});
