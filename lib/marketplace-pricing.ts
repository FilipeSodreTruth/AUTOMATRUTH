import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { fromJsonString } from "@/lib/json";
import {
  readMlPackageDimensions,
  type MlPackageDimensions
} from "@/lib/ml-package-dimensions";
import { isConfirmedMlPricingCategory } from "@/lib/ml-pricing-category";
import { prisma } from "@/lib/prisma";
import { currentProductCost } from "@/lib/pricing-current-cost";

export const BASIS_POINTS_SCALE = 10_000;
export const MAX_MARKETPLACE_PRICE_CENTS = 100_000_000;
export const MERCADO_LIVRE_APPROVAL_POLICY_VERSION =
  "mercado-livre-br-official-2026-07";

export type MoneyCents = number;
export type BasisPoints = number;
export type Marketplace = "mercado_livre" | "shopee" | "tiktok";

export type ApprovalHashInput = {
  marketplace: Marketplace;
  projectId: string;
  productReviewId: string;
  approvedPriceCents: number;
  costCents: number;
  policyVersion: string;
  storeId: string;
  calculation: Record<string, string | number | boolean | null>;
  variations: Array<{
    sku: string | null;
    blingProductId: string | null;
  }>;
};

export type MarketplaceApprovalSnapshot = {
  marketplace: Marketplace;
  projectId: string;
  productReviewId: string;
  pricingProductResultId: string;
  pricingListingScenarioId: string | null;
  approvedPriceCents: number;
  costCents: number;
  policyVersion: string;
  storeId: string;
  calculation: Record<string, string | number | boolean | null>;
  variations: ApprovalHashInput["variations"];
  inputHash: string;
  sourceHash: string;
};

export type ValidApproval = {
  id: string;
  inputHash: string;
  approvedPriceCents: number;
  pricingProductResultId: string | null;
  pricingListingScenarioId: string | null;
  status: string;
  updatedAt: Date;
  [key: string]: unknown;
};

export type ApprovalState =
  | { status: "approved"; approval: ValidApproval }
  | { status: "stale"; reason: string }
  | { status: "missing" };

export class MarketplaceApprovalError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "MarketplaceApprovalError";
  }
}

type ApprovalProduct = {
  id: string;
  projectId: string | null;
  sku: string | null;
  blingProductId: string | null;
  relationType: string | null;
  cost: number | null;
  rawSpreadsheetData: string | null;
};

type ApprovalResult = {
  id: string;
  productReviewId: string | null;
  categoryId: string | null;
  categoryStatus: string | null;
  categoryRevision: number;
  categoryConfirmedAt: Date | null;
  cost: number | null;
  taxPercent: number | null;
  extraPercent: number | null;
  extraFixedFee: number | null;
  shippingCostAmount: number | null;
  desiredMarginPercent: number | null;
  productReview: ApprovalProduct | null;
  pricingRun: {
    projectId: string | null;
    marketplace: string;
    policyVersion: string | null;
    sellerType: string | null;
    sellerReputation: string | null;
    project: {
      id: string;
      ownerId: string;
      [key: string]: unknown;
    } | null;
  };
};

type ApprovalScenario = {
  id: string;
  pricingProductResultId: string;
  listingTypeId: string;
  buyerShippingStatus: string;
  logisticType: string | null;
  shippingMode: string | null;
  sellerReputation: string | null;
  quoteMetadata: string | null;
};

type ApprovalDatabase = Pick<
  Prisma.TransactionClient,
  | "pricingProductResult"
  | "pricingListingScenario"
  | "projectMarketplaceConfig"
  | "productReview"
>;

export function buildMarketplaceApprovalHash(
  input: ApprovalHashInput
): string {
  assertApprovalPrice(input.approvedPriceCents);
  assertNonNegativeCents(input.costCents, "costCents");

  const variations = canonicalVariations(input.variations);
  const calculation = Object.fromEntries(
    Object.entries(input.calculation).sort(([left], [right]) =>
      compareStrings(left, right)
    )
  );
  const canonical = JSON.stringify({
    marketplace: input.marketplace,
    projectId: input.projectId,
    productReviewId: input.productReviewId,
    approvedPriceCents: input.approvedPriceCents,
    costCents: input.costCents,
    policyVersion: input.policyVersion,
    storeId: input.storeId,
    calculation,
    variations
  });

  return createHash("sha256").update(canonical).digest("hex");
}

export async function deriveMarketplaceApprovalSnapshot(input: {
  pricingProductResultId: string;
  approvedPriceCents: number;
  pricingListingScenarioId: string | null;
  mode?: "strict-approval" | "revalidation";
  database?: ApprovalDatabase;
  authorizeProject?: (
    project: NonNullable<ApprovalResult["pricingRun"]["project"]>
  ) => boolean | Promise<boolean>;
  authoritativeCalculation?: Record<
    string,
    string | number | boolean | null
  >;
}): Promise<MarketplaceApprovalSnapshot & {
  project: NonNullable<ApprovalResult["pricingRun"]["project"]>;
  configurationMatches: boolean;
}> {
  assertApprovalPrice(input.approvedPriceCents);
  const database = input.database ?? prisma;
  const result = await database.pricingProductResult.findUnique({
    where: { id: input.pricingProductResultId },
    include: {
      pricingRun: { include: { project: true } },
      productReview: true
    }
  }) as ApprovalResult | null;
  const project = result?.pricingRun.project;
  if (
    !result ||
    !project ||
    !result.productReview ||
    result.productReviewId !== result.productReview.id ||
    result.pricingRun.projectId !== project.id ||
    result.productReview.projectId !== project.id
  ) {
    throw new MarketplaceApprovalError(
      "Resultado não encontrado.",
      404
    );
  }
  if (input.authorizeProject && !(await input.authorizeProject(project))) {
    throw new MarketplaceApprovalError(
      "Resultado não encontrado.",
      404
    );
  }
  if (result.productReview.relationType === "variation") {
    throw new MarketplaceApprovalError(
      "A aprovação deve usar o produto-pai.",
      422
    );
  }

  const marketplace = parseMarketplace(result.pricingRun.marketplace);
  if (
    marketplace === "mercado_livre" &&
    !isConfirmedMlPricingCategory(result.categoryStatus)
  ) {
    throw new MarketplaceApprovalError(
      "Confirme a categoria do Mercado Livre antes de aprovar.",
      422
    );
  }
  const scenario = await resolveApprovalScenario(
    database,
    marketplace,
    result.id,
    input.pricingListingScenarioId
  );
  const config = await database.projectMarketplaceConfig.findUnique({
    where: {
      projectId_marketplace: {
        projectId: project.id,
        marketplace
      }
    }
  });
  const variations = canonicalVariations(result.productReview.sku
    ? await database.productReview.findMany({
        where: {
          projectId: project.id,
          parentSku: result.productReview.sku,
          relationType: "variation"
        },
        select: {
          sku: true,
          blingProductId: true
        }
      })
    : []);
  const costCents = readCurrentCostCents(
    result.productReview,
    result.cost
  );
  const policyVersion = await readCurrentPolicyVersion(
    marketplace
  );
  let configurationMatches = true;
  if (marketplace === "shopee") {
    const runSellerType = parseShopeeSellerType(
      result.pricingRun.sellerType
    );
    const currentSellerType = parseShopeeSellerType(
      config?.sellerType
    );
    if (runSellerType !== currentSellerType) {
      configurationMatches = false;
      if ((input.mode ?? "strict-approval") === "strict-approval") {
        throw new MarketplaceApprovalError(
          "O tipo de vendedor Shopee mudou. Gere uma nova rodada Shopee antes de aprovar.",
          409
        );
      }
    }
  }
  const calculation = input.authoritativeCalculation ?? (
    marketplace === "shopee"
    ? await buildShopeeCalculation(
        result,
        input.approvedPriceCents,
        costCents
      )
    : marketplace === "tiktok"
    ? await buildTikTokCalculation(
        result,
        input.approvedPriceCents,
        costCents
      )
    : await buildMlCalculation(
        result,
        scenario!,
        input.approvedPriceCents,
        costCents
      ));
  if (input.authoritativeCalculation && marketplace !== "mercado_livre") {
    throw new MarketplaceApprovalError(
      "Cálculo autoritativo externo inválido para este marketplace.",
      422
    );
  }
  const hashInput: ApprovalHashInput = {
    marketplace,
    projectId: project.id,
    productReviewId: result.productReview.id,
    approvedPriceCents: input.approvedPriceCents,
    costCents,
    policyVersion,
    storeId: config?.blingStoreId ?? "",
    calculation,
    variations
  };

  return {
    ...hashInput,
    pricingProductResultId: result.id,
    pricingListingScenarioId: scenario?.id ?? null,
    inputHash: buildMarketplaceApprovalHash(hashInput),
    sourceHash: buildApprovalSourceHash({
      result,
      scenario,
      config,
      variations,
      costCents,
      policyVersion
    }),
    project,
    configurationMatches
  };
}

function buildApprovalSourceHash(input: {
  result: ApprovalResult;
  scenario: ApprovalScenario | null;
  config: {
    blingStoreId?: string | null;
    sellerType?: string | null;
  } | null;
  variations: ApprovalHashInput["variations"];
  costCents: number;
  policyVersion: string;
}): string {
  const result = input.result;
  return createHash("sha256").update(JSON.stringify({
    result: {
      id: result.id,
      productReviewId: result.productReviewId,
      categoryId: result.categoryId,
      categoryStatus: result.categoryStatus,
      categoryRevision: result.categoryRevision,
      categoryConfirmedAt: result.categoryConfirmedAt,
      cost: result.cost,
      taxPercent: result.taxPercent,
      extraPercent: result.extraPercent,
      extraFixedFee: result.extraFixedFee,
      shippingCostAmount: result.shippingCostAmount,
      desiredMarginPercent: result.desiredMarginPercent
    },
    product: result.productReview,
    run: {
      projectId: result.pricingRun.projectId,
      marketplace: result.pricingRun.marketplace,
      policyVersion: result.pricingRun.policyVersion,
      sellerType: result.pricingRun.sellerType,
      sellerReputation: result.pricingRun.sellerReputation
    },
    scenario: input.scenario,
    config: input.config,
    variations: input.variations,
    costCents: input.costCents,
    policyVersion: input.policyVersion
  })).digest("hex");
}

export async function loadApprovalState(
  approvalId: string
): Promise<ApprovalState> {
  const approval = await prisma.marketplacePriceApproval.findUnique({
    where: { id: approvalId }
  }) as ValidApproval & { status: string } | null;
  if (!approval || approval.status === "revoked") {
    return { status: "missing" };
  }
  if (approval.status === "stale") {
    return {
      status: "stale",
      reason: "Os dados usados na aprovação mudaram."
    };
  }

  if (!approval.pricingProductResultId) {
    throw new MarketplaceApprovalError(
      "Não foi possível validar a aprovação.",
      422
    );
  }
  const current = await deriveMarketplaceApprovalSnapshot({
    pricingProductResultId: approval.pricingProductResultId,
    approvedPriceCents: approval.approvedPriceCents,
    pricingListingScenarioId:
      approval.pricingListingScenarioId ?? null,
    mode: "revalidation"
  });
  const currentHash = current.inputHash;
  if (
    !current.configurationMatches ||
    currentHash !== approval.inputHash
  ) {
    const invalidated = await prisma.marketplacePriceApproval.updateMany({
      where: {
        id: approval.id,
        status: "approved",
        inputHash: approval.inputHash,
        updatedAt: approval.updatedAt
      },
      data: {
        status: "stale",
        invalidatedAt: new Date()
      }
    });
    if (invalidated.count === 0) {
      const concurrent = await prisma.marketplacePriceApproval.findUnique({
        where: { id: approval.id }
      }) as ValidApproval | null;
      if (concurrent?.status === "approved") {
        return { status: "approved", approval: concurrent };
      }
      if (!concurrent || concurrent.status === "revoked") {
        return { status: "missing" };
      }
    }
    return {
      status: "stale",
      reason: "Os dados usados na aprovação mudaram."
    };
  }

  return { status: "approved", approval };
}

function parseMarketplace(value: string): Marketplace {
  if (value === "mercado_livre" || value === "shopee" || value === "tiktok") {
    return value;
  }
  throw new MarketplaceApprovalError(
    "Marketplace da rodada inválido.",
    422
  );
}

async function resolveApprovalScenario(
  database: ApprovalDatabase,
  marketplace: Marketplace,
  resultId: string,
  scenarioId: string | null
): Promise<ApprovalScenario | null> {
  if (marketplace === "shopee" || marketplace === "tiktok") {
    if (scenarioId !== null) {
      throw new MarketplaceApprovalError(
        `${marketplace === "shopee" ? "Shopee" : "TikTok Shop"} não aceita cenário de anúncio.`,
        400
      );
    }
    return null;
  }
  if (!scenarioId) {
    throw new MarketplaceApprovalError(
      "Cenário de anúncio obrigatório para Mercado Livre.",
      400
    );
  }
  const scenario = await database.pricingListingScenario.findUnique({
    where: { id: scenarioId }
  }) as ApprovalScenario | null;
  if (!scenario || scenario.pricingProductResultId !== resultId) {
    throw new MarketplaceApprovalError(
      "Cenário não pertence ao resultado.",
      400
    );
  }
  if (
    scenario.listingTypeId !== "gold_special" &&
    scenario.listingTypeId !== "gold_pro"
  ) {
    throw new MarketplaceApprovalError(
      "Tipo de anúncio do cenário inválido.",
      422
    );
  }
  if (
    scenario.buyerShippingStatus !== "free" &&
    scenario.buyerShippingStatus !== "paid_by_buyer"
  ) {
    throw new MarketplaceApprovalError(
      "Escolha de frete do cenário inválida.",
      422
    );
  }
  return scenario;
}

function readCurrentCostCents(
  product: ApprovalProduct,
  fallbackCost: number | null
): number {
  const cost = currentProductCost(product, fallbackCost);
  if (cost == null || cost <= 0) {
    throw new MarketplaceApprovalError(
      "Produto sem custo válido.",
      422
    );
  }
  return moneyToCents(cost, "cost");
}

async function readCurrentPolicyVersion(
  marketplace: Marketplace
): Promise<string> {
  if (marketplace === "shopee") {
    const shopee = await import("@/lib/shopee-pricing");
    return normalizePolicyVersion(shopee.SHOPEE_POLICY_VERSION);
  }
  if (marketplace === "tiktok") {
    const tiktok = await import("@/lib/tiktok-pricing");
    return normalizePolicyVersion(tiktok.TIKTOK_POLICY_VERSION);
  }
  return normalizePolicyVersion(
    MERCADO_LIVRE_APPROVAL_POLICY_VERSION
  );
}

export async function buildShopeeCalculation(
  result: Pick<ApprovalResult, "desiredMarginPercent" | "taxPercent" | "extraPercent" | "extraFixedFee" | "shippingCostAmount"> & {
    pricingRun: Pick<ApprovalResult["pricingRun"], "sellerType">
  },
  approvedPriceCents: number,
  costCents: number
): Promise<Record<string, string | number | boolean | null>> {
  const sellerType = parseShopeeSellerType(
    result.pricingRun.sellerType
  );
  const desiredMarginBps = percentToBasisPoints(
    result.desiredMarginPercent ?? 0,
    "desiredMarginPercent"
  );
  const taxBps = percentToBasisPoints(
    result.taxPercent ?? 0,
    "taxPercent"
  );
  const extraPercentBps = percentToBasisPoints(
    result.extraPercent ?? 0,
    "extraPercent"
  );
  const extraFixedCents = moneyToCents(
    result.extraFixedFee ?? 0,
    "extraFixedFee"
  );
  const sellerShippingCostCents = moneyToCents(
    result.shippingCostAmount ?? 0,
    "shippingCostAmount"
  );
  const { evaluateShopeePrice } = await import("@/lib/shopee-pricing");
  const scenario = evaluateShopeePrice({
    priceCents: approvedPriceCents,
    costCents,
    sellerType,
    taxBps,
    extraPercentBps,
    extraFixedCents,
    sellerShippingCostCents
  });

  return {
    desiredMarginBps,
    taxBps,
    extraPercentBps,
    extraFixedCents,
    sellerType,
    percentBps: scenario.fees.percentBps,
    percentFeeCents: scenario.fees.percentFeeCents,
    fixedFeeCents: scenario.fees.fixedFeeCents,
    cpfExtraCents: scenario.fees.cpfExtraCents,
    totalFeeCents: scenario.fees.totalFeeCents,
    pixSubsidyBps: scenario.fees.pixSubsidyBps,
    sellerShippingCostCents: scenario.sellerShippingCostCents,
    taxCents: scenario.taxCents,
    extraPercentCents: scenario.extraPercentCents,
    calculatedExtraFixedCents: scenario.extraFixedCents,
    totalDeductionsCents: scenario.totalDeductionsCents,
    netReceivableCents: scenario.netReceivableCents,
    profitCents: scenario.profitCents,
    marginBps: scenario.marginBps
  };
}

export async function buildTikTokCalculation(
  result: Pick<ApprovalResult, "desiredMarginPercent" | "taxPercent" | "extraPercent" | "extraFixedFee" | "shippingCostAmount"> & {
    pricingRun: Pick<ApprovalResult["pricingRun"], "sellerType">
  },
  approvedPriceCents: number,
  costCents: number
): Promise<Record<string, string | number | boolean | null>> {
  const taxBps = percentToBasisPoints(
    result.taxPercent ?? 0,
    "taxPercent"
  );
  const extraPercentBps = percentToBasisPoints(
    result.extraPercent ?? 0,
    "extraPercent"
  );
  const extraFixedCents = moneyToCents(
    result.extraFixedFee ?? 0,
    "extraFixedFee"
  );
  const { evaluateTikTokPrice } = await import("@/lib/tiktok-pricing");
  const scenario = evaluateTikTokPrice({
    priceCents: approvedPriceCents,
    costCents,
    taxBps,
    extraPercentBps,
    extraFixedCents
  });

  return {
    taxBps,
    extraPercentBps,
    extraFixedCents,
    percentBps: scenario.fees.percentBps,
    percentFeeCents: scenario.fees.percentFeeCents,
    fixedFeeCents: scenario.fees.fixedFeeCents,
    shippingServiceFeeCents: scenario.shippingServiceFeeCents,
    totalFeeCents: scenario.fees.totalFeeCents,
    taxCents: scenario.taxCents,
    extraPercentCents: scenario.extraPercentCents,
    calculatedExtraFixedCents: scenario.extraFixedCents,
    totalDeductionsCents: scenario.totalDeductionsCents,
    netReceivableCents: scenario.netReceivableCents,
    profitCents: scenario.profitCents,
    marginBps: scenario.marginBps
  };
}

async function buildMlCalculation(
  result: ApprovalResult,
  scenario: ApprovalScenario,
  approvedPriceCents: number,
  costCents: number
): Promise<Record<string, string | number | boolean | null>> {
  const raw = fromJsonString<Record<string, unknown>>(
    result.productReview?.rawSpreadsheetData,
    {}
  );
  const dimensions =
    readScenarioDimensions(scenario.quoteMetadata) ??
    readMlPackageDimensions(raw);
  const sellerReputation = parseSellerReputation(
    scenario.sellerReputation ?? result.pricingRun.sellerReputation
  );
  const { evaluateMlPriceScenario } = await import(
    "@/lib/ml-pricing-scenarios"
  );
  const evaluated = await evaluateMlPriceScenario({
    categoryId: result.categoryId ?? "",
    listingTypeId: scenario.listingTypeId as "gold_special" | "gold_pro",
    price: centsToMoney(approvedPriceCents),
    cost: centsToMoney(costCents),
    taxPercent: result.taxPercent ?? 0,
    extraPercent: result.extraPercent ?? 0,
    extraFixedFee: result.extraFixedFee ?? 0,
    buyerFreeShipping: scenario.buyerShippingStatus === "free",
    dimensions,
    sellerReputation
  });
  if (
    evaluated.quoteConfidence !== "official" ||
    evaluated.suggestedPrice === null ||
    moneyToCents(evaluated.suggestedPrice, "suggestedPrice") !==
      approvedPriceCents
  ) {
    throw new MarketplaceApprovalError(
      evaluated.missingContext
        ? `Não foi possível recalcular o preço: ${evaluated.missingContext}.`
        : "Não foi possível recalcular o preço.",
      422
    );
  }

  return {
    listingTypeId: scenario.listingTypeId,
    buyerFreeShipping: scenario.buyerShippingStatus === "free",
    logisticType: scenario.logisticType,
    shippingMode: scenario.shippingMode,
    sellerReputation,
    categoryId: result.categoryId,
    categoryStatus: result.categoryStatus,
    categoryRevision: result.categoryRevision,
    categoryConfirmedAt: result.categoryConfirmedAt?.toISOString() ?? null,
    desiredMarginBps: percentToBasisPoints(
      result.desiredMarginPercent ?? 0,
      "desiredMarginPercent"
    ),
    taxBps: percentToBasisPoints(
      result.taxPercent ?? 0,
      "taxPercent"
    ),
    extraPercentBps: percentToBasisPoints(
      result.extraPercent ?? 0,
      "extraPercent"
    ),
    extraFixedCents: moneyToCents(
      result.extraFixedFee ?? 0,
      "extraFixedFee"
    ),
    mandatoryFreeShipping: evaluated.mandatoryFreeShipping,
    marketplaceFeeCents: nullableMoneyToCents(
      evaluated.saleFeeAmount
    ),
    marketplaceFeeBps: evaluated.percentageFee === null
      ? null
      : percentToBasisPoints(
          evaluated.percentageFee,
          "percentageFee"
        ),
    fixedFeeCents: nullableMoneyToCents(evaluated.fixedFeeAmount),
    shippingCostCents: nullableMoneyToCents(
      evaluated.shippingCostAmount
    ),
    taxCents: nullableMoneyToCents(evaluated.taxAmount),
    extraFeeCents: nullableMoneyToCents(evaluated.extraFeeAmount),
    netReceivableCents: nullableMoneyToCents(evaluated.netReceivable),
    netProfitCents: nullableSignedMoneyToCents(evaluated.netProfit),
    netMarginBps: evaluated.netMarginPercent === null
      ? null
      : Math.round(evaluated.netMarginPercent * 100),
    billableWeightG: evaluated.billableWeightG,
    shippingDiscountRate: evaluated.shippingDiscountRate,
    shippingDiscountType: evaluated.shippingDiscountType,
    shippingPromotedCents: nullableMoneyToCents(
      evaluated.shippingPromotedAmount
    ),
    quoteMetadata: evaluated.quoteMetadata,
    quoteConfidence: evaluated.quoteConfidence,
    missingContext: evaluated.missingContext
  };
}

function parseShopeeSellerType(
  value: string | null | undefined
): "cnpj" | "cpf_under_450" | "cpf_over_450" {
  return value === "cpf_under_450" || value === "cpf_over_450"
    ? value
    : "cnpj";
}

function parseSellerReputation(
  value: string | null
): "verde" | "amarelo" | "laranja_vermelho" {
  if (value === "amarelo") return value;
  if (
    value === "laranja_vermelho" ||
    value === "vermelho" ||
    value === "laranja"
  ) {
    return "laranja_vermelho";
  }
  return "verde";
}

function nullableMoneyToCents(value: number | null): number | null {
  return value === null ? null : moneyToCents(value, "value");
}

function readScenarioDimensions(
  quoteMetadata: string | null
): MlPackageDimensions | null {
  const metadata = asRecord(fromJsonString<unknown>(
    quoteMetadata,
    null
  ));
  const request = asRecord(metadata?.request);
  const dimensions = asRecord(request?.dimensions);
  if (!dimensions) return null;

  const heightCm = positiveFiniteNumber(dimensions.heightCm);
  const widthCm = positiveFiniteNumber(dimensions.widthCm);
  const lengthCm = positiveFiniteNumber(dimensions.lengthCm);
  const rawWeightG = positiveFiniteNumber(dimensions.weightG);
  const weightG = rawWeightG === null ? null : Math.round(rawWeightG);
  if (
    heightCm === null ||
    widthCm === null ||
    lengthCm === null ||
    weightG === null ||
    weightG <= 0
  ) {
    return null;
  }
  return {
    heightCm,
    widthCm,
    lengthCm,
    weightG
  };
}

function normalizePolicyVersion(value: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new MarketplaceApprovalError(
      "Versão da política de preços indisponível.",
      422
    );
  }
  return normalized;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function positiveFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function nullableSignedMoneyToCents(
  value: number | null
): number | null {
  if (value === null) return null;
  const cents = Math.round(value * 100);
  assertSafeInteger(cents, "value");
  return cents;
}

function assertApprovalPrice(value: number): void {
  assertSafeInteger(value, "approvedPriceCents");
  if (value <= 0 || value > MAX_MARKETPLACE_PRICE_CENTS) {
    throw new RangeError(
      `approvedPriceCents deve estar entre 1 e ${MAX_MARKETPLACE_PRICE_CENTS}`
    );
  }
}

function compareNullable(
  left: string | null,
  right: string | null
): number {
  return compareStrings(left ?? "", right ?? "");
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalVariations(
  variations: ApprovalHashInput["variations"]
): ApprovalHashInput["variations"] {
  return [...variations]
    .map((variation) => ({
      sku: variation.sku,
      blingProductId: variation.blingProductId
    }))
    .sort((left, right) =>
      compareNullable(left.blingProductId, right.blingProductId) ||
      compareNullable(left.sku, right.sku)
    );
}

export function assertSafeInteger(
  value: number,
  fieldName: string
): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${fieldName} deve ser um inteiro seguro`);
  }
}

export function assertNonNegativeCents(
  value: number,
  fieldName: string
): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

export function assertNonNegativeBasisPoints(
  value: number,
  fieldName: string
): void {
  assertSafeInteger(value, fieldName);
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}

export function roundBasisPointsAmount(
  amountCents: MoneyCents,
  basisPoints: BasisPoints
): MoneyCents {
  assertNonNegativeCents(amountCents, "amountCents");
  assertNonNegativeBasisPoints(basisPoints, "basisPoints");
  return Math.round(amountCents * basisPoints / BASIS_POINTS_SCALE);
}

export function calculateMarginBps(
  profitCents: MoneyCents,
  priceCents: MoneyCents
): BasisPoints {
  assertSafeInteger(profitCents, "profitCents");
  assertNonNegativeCents(priceCents, "priceCents");
  if (priceCents === 0) {
    throw new RangeError("priceCents deve ser maior que zero");
  }
  return Math.round(profitCents * BASIS_POINTS_SCALE / priceCents);
}

export function moneyToCents(
  value: number,
  fieldName: string
): MoneyCents {
  assertNonNegativeNumber(value, fieldName);
  const cents = Math.round(value * 100);
  assertNonNegativeCents(cents, fieldName);
  return cents;
}

export function centsToMoney(value: MoneyCents): number {
  assertNonNegativeCents(value, "value");
  return value / 100;
}

export function percentToBasisPoints(
  value: number,
  fieldName: string
): BasisPoints {
  assertNonNegativeNumber(value, fieldName);
  const basisPoints = Math.round(value * 100);
  assertNonNegativeBasisPoints(basisPoints, fieldName);
  return basisPoints;
}

export function basisPointsToPercent(value: BasisPoints): number {
  assertNonNegativeBasisPoints(value, "value");
  return value / 100;
}

function assertNonNegativeNumber(
  value: number,
  fieldName: string
): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${fieldName} deve ser um número finito`);
  }
  if (value < 0) {
    throw new RangeError(`${fieldName} não pode ser negativo`);
  }
}
