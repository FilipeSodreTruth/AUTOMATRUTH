import type { Tone } from "@/lib/hud";

export type PricingDecisionInput = {
  status: string;
  error: string | null;
  cost: number | null;
  suggestedPrice: number | null;
  marketplaceFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent?: number | null;
  extraPercent?: number | null;
  extraFixedFee?: number | null;
  competitorAverage: number | null;
  competitorCount: number;
  desiredMarginPercent: number | null;
  competitivenessStatus: string | null;
};

export type PricingDecisionStatus =
  | "Pronto"
  | "Acima do mercado"
  | "Sem concorrente"
  | "Sem custo"
  | "Prejuizo na mediana"
  | "Erro";

export type PricingDecision = {
  profit: number | null;
  netReceivable: number | null;
  taxAmount: number | null;
  extraFeeAmount: number | null;
  status: PricingDecisionStatus;
  statusTone: Tone;
  marketLabel: string;
};

export function toPricingDecision(input: PricingDecisionInput): PricingDecision {
  const netReceivable = input.suggestedPrice != null
    ? roundMoney(input.suggestedPrice - (input.marketplaceFeeAmount || 0) - (input.shippingCostAmount || 0))
    : null;
  const taxAmount = input.suggestedPrice != null
    ? roundMoney(input.suggestedPrice * ((input.taxPercent || 0) / 100))
    : null;
  const extraFeeAmount = input.suggestedPrice != null
    ? roundMoney(input.suggestedPrice * ((input.extraPercent || 0) / 100) + (input.extraFixedFee || 0))
    : null;
  const profit = input.cost != null && netReceivable != null && taxAmount != null && extraFeeAmount != null
    ? roundMoney(netReceivable - input.cost - taxAmount - extraFeeAmount)
    : null;

  return {
    profit,
    netReceivable,
    taxAmount,
    extraFeeAmount,
    status: classifyStatus(input),
    statusTone: toneFor(input),
    marketLabel: input.competitorCount > 0 ? `${input.competitorCount} anuncio${input.competitorCount === 1 ? "" : "s"}` : "Sem anuncios"
  };
}

function roundMoney(value: number) {
  return Number(value.toFixed(2));
}

function classifyStatus(input: PricingDecisionInput): PricingDecisionStatus {
  if (input.status === "error" || input.error) return "Erro";
  if (input.cost == null) return "Sem custo";

  const competitiveness = (input.competitivenessStatus || "").toLowerCase();
  if (competitiveness.includes("prejuizo")) return "Prejuizo na mediana";
  if (input.competitorCount === 0 || competitiveness.includes("sem concorrente")) return "Sem concorrente";
  if (competitiveness.includes("acima")) return "Acima do mercado";
  return "Pronto";
}

function toneFor(input: PricingDecisionInput): Tone {
  const status = classifyStatus(input);
  if (status === "Pronto") return "ok";
  if (status === "Acima do mercado") return "warn";
  if (status === "Prejuizo na mediana" || status === "Erro") return "danger";
  return "muted";
}
