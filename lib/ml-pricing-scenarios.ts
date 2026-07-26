import { meliFetchCached } from "@/lib/meli-client";
import { chargeableWeightKg } from "@/lib/ml-market";
import { lookupShippingCost } from "@/lib/shipping-tables";

export type MlScenarioDimensions = {
  heightCm: number;
  widthCm: number;
  lengthCm: number;
  weightG: number;
};

export type MlScenarioLogistics = {
  mode: "me2" | "me1" | "custom" | "not_specified";
  logisticType: string;
};

export type MlPricingScenarioQuote = {
  listingTypeId: "gold_special" | "gold_pro";
  saleFeeAmount: number | null;
  percentageFee: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  buyerFreeShipping: boolean;
  quoteConfidence: "official" | "table" | "partial" | "unavailable";
  missingContext: string | null;
};

export type CalculatedMlPricingScenario = MlPricingScenarioQuote & {
  suggestedPrice: number | null;
  taxAmount: number | null;
  extraFeeAmount: number | null;
  netReceivable: number | null;
  netProfit: number | null;
  netMarginPercent: number | null;
};

export type MlPricingScenarioInput = Omit<Parameters<typeof quoteMlPricingScenario>[0], "listingTypeId"> & {
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
};

export async function calculateMlPricingScenario(input: {
  categoryId: string;
  listingTypeId: "gold_special" | "gold_pro";
  initialPrice: number;
  cost: number;
  desiredMarginPercent: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  freeShippingPreference: "automatic" | "always";
  dimensions: MlScenarioDimensions | null;
  logistics: MlScenarioLogistics;
}): Promise<CalculatedMlPricingScenario> {
  let price = Math.max(input.initialPrice, 0.01);
  let latest: MlPricingScenarioQuote | null = null;
  for (let index = 0; index < 6; index++) {
    const buyerFreeShipping = input.freeShippingPreference === "always" || price >= 79.9;
    latest = await quoteMlPricingScenario({ categoryId: input.categoryId, price, listingTypeId: input.listingTypeId, buyerFreeShipping, dimensions: input.dimensions, logistics: input.logistics });
    if (latest.saleFeeAmount === null || latest.shippingCostAmount === null) break;
    const taxAmount = roundMoney(price * input.taxPercent / 100);
    const extraFeeAmount = roundMoney(price * input.extraPercent / 100 + input.extraFixedFee);
    const nextPrice = roundMoney(input.cost + latest.saleFeeAmount + latest.shippingCostAmount + taxAmount + extraFeeAmount + price * input.desiredMarginPercent / 100);
    if (Math.abs(nextPrice - price) < 0.01) {
      price = nextPrice;
      break;
    }
    price = nextPrice;
  }
  if (!latest || latest.saleFeeAmount === null || latest.shippingCostAmount === null) {
    return { ...(latest || unavailable({ categoryId: input.categoryId, price, listingTypeId: input.listingTypeId, buyerFreeShipping: false, dimensions: input.dimensions, logistics: input.logistics }, "cotação indisponível")), suggestedPrice: null, taxAmount: null, extraFeeAmount: null, netReceivable: null, netProfit: null, netMarginPercent: null };
  }
  // Reconsulta no preço final para não usar taxa/frete de uma iteração anterior.
  latest = await quoteMlPricingScenario({ categoryId: input.categoryId, price, listingTypeId: input.listingTypeId, buyerFreeShipping: input.freeShippingPreference === "always" || price >= 79.9, dimensions: input.dimensions, logistics: input.logistics });
  if (latest.saleFeeAmount === null || latest.shippingCostAmount === null) {
    return { ...latest, suggestedPrice: null, taxAmount: null, extraFeeAmount: null, netReceivable: null, netProfit: null, netMarginPercent: null };
  }
  let result = calculateScenarioFromQuote(latest, {
    categoryId: input.categoryId,
    price,
    cost: input.cost,
    taxPercent: input.taxPercent,
    extraPercent: input.extraPercent,
    extraFixedFee: input.extraFixedFee,
    buyerFreeShipping: input.freeShippingPreference === "always" || price >= 79.9,
    dimensions: input.dimensions,
    logistics: input.logistics
  });

  // A cotação e arredondada em cada componente. Recalcula acima do piso
  // matemático para que o preço salvo nunca fique abaixo da margem alvo.
  for (let index = 0; index < 4 && (result.netMarginPercent ?? -Infinity) < input.desiredMarginPercent; index++) {
    const saleFeePercent = latest.percentageFee ?? (latest.saleFeeAmount / price * 100);
    const variableRate = (saleFeePercent + input.taxPercent + input.extraPercent + input.desiredMarginPercent) / 100;
    if (variableRate >= 1) break;

    const fixedCosts = input.cost + latest.shippingCostAmount + (latest.percentageFee === null ? 0 : latest.fixedFeeAmount ?? 0) + input.extraFixedFee;
    price = roundMoney(Math.max(price + 0.01, fixedCosts / (1 - variableRate)));
    latest = await quoteMlPricingScenario({ categoryId: input.categoryId, price, listingTypeId: input.listingTypeId, buyerFreeShipping: input.freeShippingPreference === "always" || price >= 79.9, dimensions: input.dimensions, logistics: input.logistics });
    if (latest.saleFeeAmount === null || latest.shippingCostAmount === null) {
      return { ...latest, suggestedPrice: null, taxAmount: null, extraFeeAmount: null, netReceivable: null, netProfit: null, netMarginPercent: null };
    }
    result = calculateScenarioFromQuote(latest, {
      categoryId: input.categoryId,
      price,
      cost: input.cost,
      taxPercent: input.taxPercent,
      extraPercent: input.extraPercent,
      extraFixedFee: input.extraFixedFee,
      buyerFreeShipping: input.freeShippingPreference === "always" || price >= 79.9,
      dimensions: input.dimensions,
      logistics: input.logistics
    });
  }

  if ((result.netMarginPercent ?? -Infinity) < input.desiredMarginPercent) {
    return { ...result, suggestedPrice: null, quoteConfidence: "partial", missingContext: "não foi possível atingir a margem alvo com as tarifas calculadas" };
  }
  return result;
}

export async function evaluateMlPriceScenario(input: {
  categoryId: string;
  listingTypeId: "gold_special" | "gold_pro";
  price: number;
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  buyerFreeShipping: boolean;
  dimensions: MlScenarioDimensions | null;
  logistics: MlScenarioLogistics;
}): Promise<CalculatedMlPricingScenario> {
  const quote = await quoteMlPricingScenario(input);
  if (quote.saleFeeAmount === null || quote.shippingCostAmount === null) {
    return { ...quote, suggestedPrice: input.price, taxAmount: null, extraFeeAmount: null, netReceivable: null, netProfit: null, netMarginPercent: null };
  }
  const taxAmount = roundMoney(input.price * input.taxPercent / 100);
  const extraFeeAmount = roundMoney(input.price * input.extraPercent / 100 + input.extraFixedFee);
  const netReceivable = roundMoney(input.price - quote.saleFeeAmount - quote.shippingCostAmount);
  const netProfit = roundMoney(netReceivable - input.cost - taxAmount - extraFeeAmount);
  return { ...quote, suggestedPrice: input.price, taxAmount, extraFeeAmount, netReceivable, netProfit, netMarginPercent: roundMoney(netProfit / input.price * 100) };
}

/**
 * The listing-prices endpoint returns both listing types in one response when
 * listing_type_id is omitted. The simulator uses this so changing Classico /
 * Premium is instant and never sends two serial quotes for the same price.
 */
export async function evaluateMlPriceScenarios(input: MlPricingScenarioInput): Promise<CalculatedMlPricingScenario[]> {
  const feesResponse = await fetchListingPrices(input);
  return (["gold_special", "gold_pro"] as const).map((listingTypeId) => {
    const quote = quoteFromFee({ ...input, listingTypeId }, findFee(feesResponse.body, listingTypeId), feesResponse.ok);
    return calculateScenarioFromQuote(quote, input);
  });
}

export async function quoteMlPricingScenario(input: {
  categoryId: string;
  price: number;
  listingTypeId: "gold_special" | "gold_pro";
  buyerFreeShipping: boolean;
  dimensions: MlScenarioDimensions | null;
  logistics: MlScenarioLogistics;
}): Promise<MlPricingScenarioQuote> {
  const feesResponse = await fetchListingPrices(input);
  return quoteFromFee(input, findFee(feesResponse.body, input.listingTypeId), feesResponse.ok);
}

async function fetchListingPrices(input: Pick<Parameters<typeof quoteMlPricingScenario>[0], "categoryId" | "price" | "dimensions" | "logistics">) {
  return meliFetchCached<any[]>("/sites/MLB/listing_prices", {
    query: {
      category_id: input.categoryId,
      price: input.price,
      currency_id: "BRL",
      logistic_type: input.logistics.logisticType,
      shipping_mode: input.logistics.mode,
      billable_weight: input.dimensions?.weightG
    }
  }, 5 * 60_000);
}

function findFee(body: any, listingTypeId: MlPricingScenarioQuote["listingTypeId"]) {
  return Array.isArray(body)
    ? body.find((item) => item?.listing_type_id === listingTypeId)
    : body?.listing_type_id === listingTypeId ? body : null;
}

function quoteFromFee(input: Parameters<typeof quoteMlPricingScenario>[0], fee: any, feesAvailable: boolean): MlPricingScenarioQuote {
  const saleFeeAmount = numberOrNull(fee?.sale_fee_amount ?? fee?.sale_fee_details?.gross_amount);
  const percentageFee = numberOrNull(fee?.sale_fee_details?.percentage_fee);
  const fixedFeeAmount = numberOrNull(fee?.sale_fee_details?.fixed_fee) ?? 0;

  if (!feesAvailable || saleFeeAmount === null) {
    return unavailable(input, "taxa de venda indisponível");
  }
  if (!input.dimensions) {
    return { listingTypeId: input.listingTypeId, saleFeeAmount, percentageFee, fixedFeeAmount, shippingCostAmount: null, buyerFreeShipping: input.buyerFreeShipping, quoteConfidence: "partial", missingContext: "dimensões do produto ausentes" };
  }

  const { heightCm, widthCm, lengthCm, weightG } = input.dimensions;
  const chargeableWeight = chargeableWeightKg(weightG / 1000, heightCm, widthCm, lengthCm);
  // A tabela geral do ML e aplicada ao vendedor pela faixa de preco e peso
  // faturavel. O que o comprador ve no checkout nao zera esse custo do anuncio.
  const shippingCostAmount = chargeableWeight != null
    ? lookupShippingCost(chargeableWeight, input.price, "verde")
    : 0;

  return { listingTypeId: input.listingTypeId, saleFeeAmount, percentageFee, fixedFeeAmount, shippingCostAmount, buyerFreeShipping: input.buyerFreeShipping, quoteConfidence: "table", missingContext: null };
}

function calculateScenarioFromQuote(quote: MlPricingScenarioQuote, input: MlPricingScenarioInput): CalculatedMlPricingScenario {
  if (quote.saleFeeAmount === null || quote.shippingCostAmount === null) {
    return { ...quote, suggestedPrice: input.price, taxAmount: null, extraFeeAmount: null, netReceivable: null, netProfit: null, netMarginPercent: null };
  }
  const taxAmount = roundMoney(input.price * input.taxPercent / 100);
  const extraFeeAmount = roundMoney(input.price * input.extraPercent / 100 + input.extraFixedFee);
  const netReceivable = roundMoney(input.price - quote.saleFeeAmount - quote.shippingCostAmount);
  const netProfit = roundMoney(netReceivable - input.cost - taxAmount - extraFeeAmount);
  return { ...quote, suggestedPrice: input.price, taxAmount, extraFeeAmount, netReceivable, netProfit, netMarginPercent: roundMoney(netProfit / input.price * 100) };
}

function unavailable(input: Parameters<typeof quoteMlPricingScenario>[0], missingContext: string): MlPricingScenarioQuote {
  return { listingTypeId: input.listingTypeId, saleFeeAmount: null, percentageFee: null, fixedFeeAmount: null, shippingCostAmount: null, buyerFreeShipping: input.buyerFreeShipping, quoteConfidence: "unavailable", missingContext };
}

function numberOrNull(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function roundMoney(value: number) {
  return Number(value.toFixed(2));
}
