export type EvidenceSource = "catalog" | "photo_observation" | "ml_official" | "public_page";
export type EvidenceLevel = "strong" | "moderate" | "insufficient";
export type CompetitionLevel = "low" | "medium" | "high" | "unavailable";
export type EvidenceConfidence = "high" | "medium" | "low";
export type OpportunityConclusion =
  | "investigate_first"
  | "small_batch_test"
  | "request_information"
  | "do_not_prioritize"
  | "inconclusive";
export type ResearchStatus = "pending" | "running" | "review" | "completed" | "error";
