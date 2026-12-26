import { persistedPresentation, toCents, percentToBps } from "@/lib/pricing-saved-presentation";
import {
  evaluateShopeePrice,
  type ShopeeScenario,
  type ShopeeSellerType
} from "@/lib/shopee-pricing";
import { money } from "@/lib/utils";
export { persistedPresentation };

export type ShopeeApproval = {
  id: string;
  status: string;
  approvedPriceCents: number;
};

export type ShopeePricingTableResult = {
  id: string;
  productReviewId: string | null;
  productName: string;
  sku: string | null;
  cost: number | null;
  suggestedPrice: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent: number | null;
  extraPercent: number | null;
  extraFixedFee: number | null;
  rawMarketplaceFee: string | null;
  // sellerType configurado no projeto quando essa decisao foi gerada -
  // comparado ao sellerType ATUAL (carregado ao vivo pelo painel) pra
  // detectar drift de configuracao por card (ver approvalSituation).
  pricingRun?: { sellerType: string | null } | null;
  productReview: {
    blingProductId: string | null;
    ownImages?: string | null;
    marketplacePriceApprovals: ShopeeApproval[];
  } | null;
};

export type Presentation = {
  priceCents: number;
  totalFeeCents: number;
  netReceivableCents: number;
  profitCents: number | null;
  marginBps: number | null;
  scenario: ShopeeScenario | null;
};

export function presentationFor(
  result: ShopeePricingTableResult,
  editedPrice: string | undefined,
  editedCost: string | undefined,
  sellerType: ShopeeSellerType
): Presentation | null {
  const costCents = editedCost !== undefined
    ? parseMoneyCents(editedCost)
    : toCents(result.cost);
  if (editedPrice !== undefined) {
    const priceCents = parseMoneyCents(editedPrice);
    if (priceCents == null || priceCents <= 0) return null;
    try {
      // costCents so e obrigatorio pro motor calcular fees/net-receivable -
      // esses NAO dependem do valor de custo em si (so lucro/margem dependem).
      // Quando falta custo, passa 0 so pro motor rodar e depois sobrescreve
      // lucro/margem pra null - nunca usa esse 0 como custo real.
      const scenario = evaluateShopeePrice({
        priceCents,
        costCents: costCents ?? 0,
        sellerType,
        taxBps: percentToBps(result.taxPercent),
        extraPercentBps: percentToBps(result.extraPercent),
        extraFixedCents: toCents(result.extraFixedFee) ?? 0,
        sellerShippingCostCents: toCents(result.shippingCostAmount) ?? 0
      });
      return {
        priceCents,
        totalFeeCents: scenario.totalDeductionsCents,
        netReceivableCents: scenario.netReceivableCents,
        profitCents: costCents != null ? scenario.profitCents : null,
        marginBps: costCents != null ? scenario.marginBps : null,
        scenario
      };
    } catch {
      return null;
    }
  }
  return persistedPresentation(result, costCents);
}

export function approvalsFromResults(
  results: ShopeePricingTableResult[]
): Record<string, ShopeeApproval> {
  return Object.fromEntries(results.flatMap((result) => {
    const approval = result.productReview?.marketplacePriceApprovals[0];
    return approval ? [[result.id, approval]] : [];
  }));
}

export function approvalSituation({
  approval,
  sellerTypeMismatch,
  selected,
  linked
}: {
  approval: ShopeeApproval | undefined;
  sellerTypeMismatch: boolean;
  selected: boolean;
  linked: boolean;
}) {
  if (sellerTypeMismatch || approval?.status === "stale") {
    return {
      label: "Aprovação desatualizada",
      color: "var(--danger)"
    };
  }
  if (!approval || approval.status !== "approved") {
    return {
      label: "Aguardando aprovação",
      color: "var(--muted)"
    };
  }
  if (!linked) {
    return {
      label: "Não vinculado no Bling",
      color: "var(--warn)"
    };
  }
  if (selected) {
    return {
      label: "Pronto para enviar",
      color: "var(--ok)"
    };
  }
  return { label: "Aprovado", color: "var(--ok)" };
}

function parseMoneyCents(value: string): number | null {
  const compact = value.trim().replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  if (!compact) return null;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  const cents = Math.round(parsed * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function normalizeSellerType(value: string | null): ShopeeSellerType {
  if (
    value === "cpf_under_450" ||
    value === "cpf_over_450"
  ) {
    return value;
  }
  return "cnpj";
}

function formatDecimal(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);
}

function moneyFromCents(value: number) {
  return money(value / 100);
}

function percentFromBps(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value / 10_000);
}
