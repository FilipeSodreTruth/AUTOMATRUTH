import { OPPORTUNITY_POLICY_VERSION } from "./decision";

const CONCLUSION_REASON_CODES: Readonly<Record<string, readonly string[]>> = {
  investigate_first: ["conclusion:strong_demand_with_competitive_space"],
  small_batch_test: ["conclusion:small_test_matrix_match"],
  request_information: ["conclusion:interesting_market_with_ambiguous_product_attributes"],
  do_not_prioritize: ["conclusion:insufficient_evidence_with_high_competition"],
  inconclusive: ["conclusion:inconclusive", "conclusion:no_pilot_matrix_match"]
};

export type CurrentOpportunityDecisionAudit = {
  policyVersion: typeof OPPORTUNITY_POLICY_VERSION;
  inputs: Record<string, unknown>;
  rules: string[];
  reasons: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedCodes(value: unknown, maximum: number): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > maximum ||
    value.some((entry) => typeof entry !== "string" || entry.length < 1 || entry.length > 240)) return null;
  return value as string[];
}

export function parseCurrentOpportunityDecisionAudit(
  conclusion: string | null,
  raw: string | null
): CurrentOpportunityDecisionAudit | null {
  const expectedReasons = conclusion ? CONCLUSION_REASON_CODES[conclusion] : null;
  if (!expectedReasons) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.policyVersion !== OPPORTUNITY_POLICY_VERSION || !isRecord(parsed.inputs)) return null;
  const rules = boundedCodes(parsed.rules, 100);
  const reasons = boundedCodes(parsed.reasons, 100);
  if (!rules?.includes("matrix:pilot_v1") || !reasons || !reasons.some((reason) => expectedReasons.includes(reason))) {
    return null;
  }
  return {
    policyVersion: OPPORTUNITY_POLICY_VERSION,
    inputs: parsed.inputs,
    rules,
    reasons
  };
}
