import type {
  CompetitionLevel,
  EvidenceConfidence,
  EvidenceLevel,
  OpportunityConclusion
} from "./types";

export const OPPORTUNITY_POLICY_VERSION = "pilot-v1" as const;

export type DemandMatch = "highly_comparable" | "related_with_differences" | "not_comparable";
export type OfficialSourceStatus = "available" | "partial" | "unavailable";

export type DemandHighlight = {
  position: number;
  match: DemandMatch;
  comparabilityConfirmed: boolean;
};

export type DemandTrend = {
  specificTerm: boolean;
  match: DemandMatch;
  comparabilityConfirmed: boolean;
};

export type DemandEvidenceInput = {
  highlights: readonly DemandHighlight[];
  trends: readonly DemandTrend[];
};

export type CompetitionInput = {
  top3SellerShare?: number | null;
  sponsoredShare?: number | null;
  catalogShare?: number | null;
  priceIqrMedianRatio?: number | null;
  validPriceCount?: number;
  fullOrFreeShippingShare?: number | null;
  availableIndicators?: number;
};

export type CompetitionAlert =
  | "top3_seller_share"
  | "sponsored_share"
  | "catalog_share"
  | "compressed_prices"
  | "full_or_free_shipping_share";

export type CompetitionIndicatorKey =
  | "top3SellerShare"
  | "sponsoredShare"
  | "catalogShare"
  | "priceIqrMedianRatio"
  | "fullOrFreeShippingShare";

export type CompetitionEvaluation = {
  level: CompetitionLevel;
  alerts: CompetitionAlert[];
  availableIndicators: number;
  indicatorConfidence: "high" | "low";
  automaticRecommendationAllowed: boolean;
  missingIndicators: CompetitionIndicatorKey[];
  indicators: {
    top3SellerShare: number | null;
    sponsoredShare: number | null;
    catalogShare: number | null;
    priceIqrMedianRatio: number | null;
    validPriceCount: number;
    fullOrFreeShippingShare: number | null;
  };
};

export type ConfidenceInput = {
  validComparables: number;
  categoryConfirmed: boolean;
  photoConfirmed: boolean;
  queriesAgree: boolean;
  limitedDivergence?: boolean;
  mixedResults?: boolean;
};

export type OpportunityComparableInput = {
  included: boolean | null;
  price: number | null;
  sellerId: string | null;
  sponsored: boolean | null;
  catalogListing: boolean | null;
  fullShipping: boolean | null;
  freeShipping: boolean | null;
};

export type OpportunityEvaluationInput = {
  comparables: readonly OpportunityComparableInput[];
  officialEvidence: DemandEvidenceInput & {
    highlightsStatus: OfficialSourceStatus;
    trendsStatus: OfficialSourceStatus;
  };
  profileStatus: {
    categoryStatus: "confirmed" | "ambiguous" | "unavailable" | "invalid";
    photoStatus: "confirmed" | "pending" | "ambiguous" | "unavailable";
    queryConsistency: "consistent" | "limited_divergence" | "mixed";
    attributesAmbiguous: boolean;
  };
};

export type PriceObservation = {
  value: number;
  isOutlier: boolean;
};

export type PriceSummary = {
  min: number | null;
  median: number | null;
  q1: number | null;
  q3: number | null;
  max: number | null;
  observations: PriceObservation[];
  outlierRule: "tukey_1_5_iqr";
};

export type OpportunityDecisionInputs = {
  approvedComparableCount: number;
  ignoredComparableCount: number;
  validPriceCount: number;
  unavailablePriceCount: number;
  categoryStatus: OpportunityEvaluationInput["profileStatus"]["categoryStatus"];
  photoStatus: OpportunityEvaluationInput["profileStatus"]["photoStatus"];
  queryConsistency: OpportunityEvaluationInput["profileStatus"]["queryConsistency"];
  attributesAmbiguous: boolean;
  highlightsStatus: OfficialSourceStatus;
  trendsStatus: OfficialSourceStatus;
  highlights: DemandHighlight[];
  trends: DemandTrend[];
  competitionIndicators: CompetitionEvaluation["indicators"] & {
    availableIndicators: number;
    missingIndicators: CompetitionIndicatorKey[];
  };
};

export type OpportunityDecision = {
  demandLevel: EvidenceLevel;
  competitionLevel: CompetitionLevel;
  confidence: EvidenceConfidence;
  conclusion: OpportunityConclusion;
  reasons: string[];
  price: PriceSummary;
  policyVersion: typeof OPPORTUNITY_POLICY_VERSION;
  score: null;
  conclusionReasons: {
    policyVersion: typeof OPPORTUNITY_POLICY_VERSION;
    inputs: OpportunityDecisionInputs;
    rules: string[];
    reasons: string[];
  };
};

const POLICY_RULES = [
  "demand:strong_requires_confirmed_official_top20_or_specific_trend",
  "demand:moderate_requires_related_official_evidence_with_differences",
  "demand:absence_is_insufficient_not_zero",
  "competition:top3_sellers_gte_0_60",
  "competition:sponsored_gte_0_40",
  "competition:catalog_gte_0_60",
  "competition:iqr_over_median_lte_0_15_with_15_prices",
  "competition:full_or_free_shipping_gte_0_70_when_available",
  "competition:two_alerts_high_one_medium_zero_low",
  "competition:fewer_than_three_indicators_blocks_automatic_recommendation",
  "confidence:high_requires_confirmed_category_photo_consistent_queries_and_15_comparables",
  "confidence:medium_requires_8_to_14_comparables_or_limited_divergence",
  "confidence:low_blocks_automatic_recommendation",
  "price:linear_interpolation_quartiles",
  "price:tukey_outliers_remain_visible",
  "matrix:pilot_v1"
];

function quantile(sorted: readonly number[], probability: number): number | null {
  if (sorted.length === 0) return null;
  const index = (sorted.length - 1) * probability;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

export function priceSummary(prices: readonly number[]): PriceSummary {
  if (prices.some((price) => !Number.isFinite(price) || price <= 0)) {
    throw new TypeError("Prices must be finite positive numbers.");
  }
  const sorted = [...prices].sort((left, right) => left - right);
  const q1 = quantile(sorted, 0.25);
  const median = quantile(sorted, 0.5);
  const q3 = quantile(sorted, 0.75);
  if (q1 === null || q3 === null) {
    return {
      min: null,
      median: null,
      q1: null,
      q3: null,
      max: null,
      observations: [],
      outlierRule: "tukey_1_5_iqr"
    };
  }
  const iqr = q3 - q1;
  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;
  return {
    min: sorted[0],
    median,
    q1,
    q3,
    max: sorted[sorted.length - 1],
    observations: sorted.map((value) => ({
      value,
      isOutlier: value < lowerFence || value > upperFence
    })),
    outlierRule: "tukey_1_5_iqr"
  };
}

function validShare(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function validRatio(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function normalizedIndicatorCount(input: CompetitionInput): number {
  return [
    validShare(input.top3SellerShare),
    validShare(input.sponsoredShare),
    validShare(input.catalogShare),
    validRatio(input.priceIqrMedianRatio) && (input.validPriceCount ?? 0) >= 15,
    validShare(input.fullOrFreeShippingShare)
  ].filter(Boolean).length;
}

export function evaluateCompetition(input: CompetitionInput): CompetitionEvaluation {
  const alerts: CompetitionAlert[] = [];
  if (validShare(input.top3SellerShare) && input.top3SellerShare >= 0.6) alerts.push("top3_seller_share");
  if (validShare(input.sponsoredShare) && input.sponsoredShare >= 0.4) alerts.push("sponsored_share");
  if (validShare(input.catalogShare) && input.catalogShare >= 0.6) alerts.push("catalog_share");
  if (validRatio(input.priceIqrMedianRatio) && (input.validPriceCount ?? 0) >= 15 && input.priceIqrMedianRatio <= 0.15) {
    alerts.push("compressed_prices");
  }
  if (validShare(input.fullOrFreeShippingShare) && input.fullOrFreeShippingShare >= 0.7) {
    alerts.push("full_or_free_shipping_share");
  }
  const availableIndicators = normalizedIndicatorCount(input);
  const missingIndicators: CompetitionIndicatorKey[] = [
    !validShare(input.top3SellerShare) ? "top3SellerShare" : null,
    !validShare(input.sponsoredShare) ? "sponsoredShare" : null,
    !validShare(input.catalogShare) ? "catalogShare" : null,
    !(validRatio(input.priceIqrMedianRatio) && (input.validPriceCount ?? 0) >= 15) ? "priceIqrMedianRatio" : null,
    !validShare(input.fullOrFreeShippingShare) ? "fullOrFreeShippingShare" : null
  ].filter((indicator): indicator is CompetitionIndicatorKey => indicator !== null);
  const level: CompetitionLevel = availableIndicators === 0
    ? "unavailable"
    : alerts.length >= 2
      ? "high"
      : alerts.length === 1
        ? "medium"
        : "low";
  return {
    level,
    alerts,
    availableIndicators,
    indicatorConfidence: availableIndicators >= 3 ? "high" : "low",
    automaticRecommendationAllowed: availableIndicators >= 3,
    missingIndicators,
    indicators: {
      top3SellerShare: validShare(input.top3SellerShare) ? input.top3SellerShare : null,
      sponsoredShare: validShare(input.sponsoredShare) ? input.sponsoredShare : null,
      catalogShare: validShare(input.catalogShare) ? input.catalogShare : null,
      priceIqrMedianRatio: validRatio(input.priceIqrMedianRatio) ? input.priceIqrMedianRatio : null,
      validPriceCount: Number.isInteger(input.validPriceCount) && input.validPriceCount! >= 0 ? input.validPriceCount! : 0,
      fullOrFreeShippingShare: validShare(input.fullOrFreeShippingShare) ? input.fullOrFreeShippingShare : null
    }
  };
}

export function evaluateConfidence(input: ConfidenceInput): EvidenceConfidence {
  if (
    !Number.isInteger(input.validComparables) ||
    input.validComparables < 8 ||
    !input.categoryConfirmed ||
    !input.photoConfirmed ||
    input.mixedResults ||
    (!input.queriesAgree && !input.limitedDivergence)
  ) return "low";
  if (input.validComparables >= 15 && input.queriesAgree) return "high";
  return "medium";
}

export function evaluateDemand(input: DemandEvidenceInput): EvidenceLevel {
  const strongHighlight = input.highlights.some((highlight) =>
    Number.isInteger(highlight.position) &&
    highlight.position >= 1 &&
    highlight.position <= 20 &&
    highlight.match === "highly_comparable" &&
    highlight.comparabilityConfirmed
  );
  const strongTrend = input.trends.some((trend) =>
    trend.specificTerm &&
    trend.match === "highly_comparable" &&
    trend.comparabilityConfirmed
  );
  if (strongHighlight || strongTrend) return "strong";

  const moderateHighlight = input.highlights.some((highlight) =>
    Number.isInteger(highlight.position) &&
    highlight.position >= 1 &&
    highlight.position <= 20 &&
    highlight.match === "related_with_differences" &&
    highlight.comparabilityConfirmed
  );
  const moderateTrend = input.trends.some((trend) =>
    trend.match === "related_with_differences" &&
    trend.comparabilityConfirmed
  );
  return moderateHighlight || moderateTrend ? "moderate" : "insufficient";
}

function share(values: readonly boolean[]): number | null {
  if (values.length === 0) return null;
  return values.filter(Boolean).length / values.length;
}

function completeShare(values: readonly boolean[], expectedCount: number): number | null {
  return expectedCount > 0 && values.length === expectedCount ? share(values) : null;
}

function competitionFromComparables(comparables: readonly OpportunityComparableInput[]): CompetitionInput {
  const sellerIds = comparables
    .map((comparable) => comparable.sellerId?.trim() ?? "")
    .filter(Boolean);
  let top3SellerShare: number | null = null;
  if (sellerIds.length === comparables.length && sellerIds.length > 0) {
    const counts = new Map<string, number>();
    for (const sellerId of sellerIds) counts.set(sellerId, (counts.get(sellerId) ?? 0) + 1);
    const top3Count = [...counts.values()].sort((left, right) => right - left).slice(0, 3)
      .reduce((total, count) => total + count, 0);
    top3SellerShare = top3Count / sellerIds.length;
  }

  const sponsored = comparables
    .map((comparable) => comparable.sponsored)
    .filter((value): value is boolean => typeof value === "boolean");
  const catalog = comparables
    .map((comparable) => comparable.catalogListing)
    .filter((value): value is boolean => typeof value === "boolean");
  const fulfillment = comparables.flatMap((comparable) => {
    if (comparable.fullShipping === true || comparable.freeShipping === true) return [true];
    if (comparable.fullShipping === false && comparable.freeShipping === false) return [false];
    return [];
  });
  const prices = comparables
    .map((comparable) => comparable.price)
    .filter((price): price is number => typeof price === "number" && Number.isFinite(price) && price > 0);
  const summary = priceSummary(prices);
  const priceIqrMedianRatio = prices.length >= 15 && summary.median !== null && summary.median > 0 &&
    summary.q1 !== null && summary.q3 !== null
    ? (summary.q3 - summary.q1) / summary.median
    : null;
  const indicators = {
    top3SellerShare,
    sponsoredShare: completeShare(sponsored, comparables.length),
    catalogShare: completeShare(catalog, comparables.length),
    priceIqrMedianRatio,
    validPriceCount: prices.length,
    fullOrFreeShippingShare: share(fulfillment)
  };
  return {
    ...indicators,
    availableIndicators: normalizedIndicatorCount(indicators)
  };
}

function demandReason(level: EvidenceLevel): string {
  if (level === "strong") return "demand:confirmed_specific_official_signal";
  if (level === "moderate") return "demand:related_official_signal_with_differences";
  return "demand:no_specific_official_signal_found";
}

function confidenceReason(level: EvidenceConfidence): string {
  if (level === "high") return "confidence:confirmed_context_consistent_queries_and_at_least_15_comparables";
  if (level === "medium") return "confidence:8_to_14_comparables_or_limited_query_divergence";
  return "confidence:low_due_to_sample_or_ambiguous_context";
}

function sortedDemandInputs(input: DemandEvidenceInput): DemandEvidenceInput {
  return {
    highlights: [...input.highlights].sort((left, right) =>
      left.position - right.position ||
      left.match.localeCompare(right.match) ||
      Number(right.comparabilityConfirmed) - Number(left.comparabilityConfirmed)
    ),
    trends: [...input.trends].sort((left, right) =>
      left.match.localeCompare(right.match) ||
      Number(right.specificTerm) - Number(left.specificTerm) ||
      Number(right.comparabilityConfirmed) - Number(left.comparabilityConfirmed)
    )
  };
}

export function evaluateOpportunity(input: OpportunityEvaluationInput): OpportunityDecision {
  const approved = input.comparables.filter((comparable) => comparable.included === true);
  const prices = approved
    .map((comparable) => comparable.price)
    .filter((price): price is number => typeof price === "number" && Number.isFinite(price) && price > 0);
  const price = priceSummary(prices);
  const demandLevel = evaluateDemand(input.officialEvidence);
  const competition = evaluateCompetition(competitionFromComparables(approved));
  const baseConfidence = evaluateConfidence({
    validComparables: approved.length,
    categoryConfirmed: input.profileStatus.categoryStatus === "confirmed",
    photoConfirmed: input.profileStatus.photoStatus === "confirmed",
    queriesAgree: input.profileStatus.queryConsistency === "consistent",
    limitedDivergence: input.profileStatus.queryConsistency === "limited_divergence",
    mixedResults: input.profileStatus.queryConsistency === "mixed"
  });
  const confidence: EvidenceConfidence = competition.automaticRecommendationAllowed
    ? baseConfidence
    : "low";
  const sourcesComplete = input.officialEvidence.highlightsStatus === "available" &&
    input.officialEvidence.trendsStatus === "available";
  const blockers: string[] = [];
  if (confidence === "low") blockers.push("matrix:low_confidence_blocks_automatic_recommendation");
  if (!sourcesComplete) blockers.push("matrix:official_source_unavailable_or_partial");
  if (input.profileStatus.queryConsistency === "mixed") blockers.push("matrix:unresolved_query_divergence");
  if (!competition.automaticRecommendationAllowed) blockers.push("matrix:fewer_than_three_competition_indicators");

  let conclusion: OpportunityConclusion;
  let conclusionReason: string;
  if (blockers.length > 0) {
    conclusion = "inconclusive";
    conclusionReason = "conclusion:inconclusive";
  } else if (input.profileStatus.attributesAmbiguous && demandLevel !== "insufficient") {
    conclusion = "request_information";
    conclusionReason = "conclusion:interesting_market_with_ambiguous_product_attributes";
  } else if (
    demandLevel === "strong" &&
    (competition.level === "low" || competition.level === "medium") &&
    (confidence === "high" || confidence === "medium")
  ) {
    conclusion = "investigate_first";
    conclusionReason = "conclusion:strong_demand_with_competitive_space";
  } else if (
    (demandLevel === "moderate" && (competition.level === "low" || competition.level === "medium")) ||
    (demandLevel === "strong" && competition.level === "high")
  ) {
    conclusion = "small_batch_test";
    conclusionReason = "conclusion:small_test_matrix_match";
  } else if (demandLevel === "insufficient" && competition.level === "high") {
    conclusion = "do_not_prioritize";
    conclusionReason = "conclusion:insufficient_evidence_with_high_competition";
  } else {
    conclusion = "inconclusive";
    conclusionReason = "conclusion:no_pilot_matrix_match";
  }

  const reasons = [
    demandReason(demandLevel),
    ...competition.alerts.map((alert) => `competition:alert:${alert}`),
    competition.automaticRecommendationAllowed
      ? "competition:at_least_three_indicators"
      : "competition:fewer_than_three_indicators",
    ...competition.missingIndicators.map((indicator) => `competition:missing_indicator:${indicator}`),
    ...(competition.automaticRecommendationAllowed
      ? [confidenceReason(confidence)]
      : [
          ...(baseConfidence === "low" ? [confidenceReason(baseConfidence)] : []),
          "confidence:low_due_to_competition_indicator_coverage"
        ]),
    ...blockers,
    conclusionReason
  ];
  const sortedDemand = sortedDemandInputs(input.officialEvidence);
  const auditInputs: OpportunityDecisionInputs = {
    approvedComparableCount: approved.length,
    ignoredComparableCount: input.comparables.length - approved.length,
    validPriceCount: prices.length,
    unavailablePriceCount: approved.length - prices.length,
    categoryStatus: input.profileStatus.categoryStatus,
    photoStatus: input.profileStatus.photoStatus,
    queryConsistency: input.profileStatus.queryConsistency,
    attributesAmbiguous: input.profileStatus.attributesAmbiguous,
    highlightsStatus: input.officialEvidence.highlightsStatus,
    trendsStatus: input.officialEvidence.trendsStatus,
    highlights: [...sortedDemand.highlights],
    trends: [...sortedDemand.trends],
    competitionIndicators: {
      ...competition.indicators,
      availableIndicators: competition.availableIndicators,
      missingIndicators: [...competition.missingIndicators]
    }
  };
  return {
    demandLevel,
    competitionLevel: competition.level,
    confidence,
    conclusion,
    reasons,
    price,
    policyVersion: OPPORTUNITY_POLICY_VERSION,
    score: null,
    conclusionReasons: {
      policyVersion: OPPORTUNITY_POLICY_VERSION,
      inputs: auditInputs,
      rules: [...POLICY_RULES],
      reasons: [...reasons]
    }
  };
}
