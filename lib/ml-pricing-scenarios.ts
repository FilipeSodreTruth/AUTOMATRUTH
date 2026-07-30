import {
  quoteOfficialMlScenario,
  type OfficialMlScenarioQuote
} from "@/lib/ml-official-pricing-quote";
import type { MlPackageDimensions } from "@/lib/ml-package-dimensions";
import type { UiSellerReputation } from "@/lib/ml-pricing-context";
import type { CachedShippingQuote } from "@/lib/ml-shipping-quote-cache";

type ListingTypeId = "gold_special" | "gold_pro";

export type MlScenarioDimensions = MlPackageDimensions;

export type MlPriceEvaluationInput = {
  categoryId: string;
  listingTypeId: ListingTypeId;
  price: number;
  cost: number;
  taxPercent: number;
  extraPercent: number;
  extraFixedFee: number;
  buyerFreeShipping: boolean;
  dimensions: MlPackageDimensions | null;
  sellerReputation: UiSellerReputation;
  // Cotacao de frete reaproveitada (dimensoes iguais a rodada anterior, <24h)
  // - pula shipping_options/free em toda iteracao da convergencia.
  pinnedShipping?: CachedShippingQuote | null;
};

export type MlSuggestedPriceInput = Omit<MlPriceEvaluationInput, "price"> & {
  initialPrice: number;
  desiredMarginPercent: number;
};

export type CalculatedMlPricingScenario = OfficialMlScenarioQuote & {
  suggestedPrice: number | null;
  quoteConfidence: "official" | "unavailable";
  taxAmount: number | null;
  extraFeeAmount: number | null;
  netReceivable: number | null;
  netProfit: number | null;
  netMarginPercent: number | null;
};

export async function evaluateMlPriceScenario(
  input: MlPriceEvaluationInput
): Promise<CalculatedMlPricingScenario> {
  const missingContext = missingInputContext(input);
  if (missingContext) {
    return unavailableWithoutQuote(input, input.price, missingContext);
  }

  const quote = await quoteOfficialMlScenario({
    categoryId: input.categoryId,
    listingTypeId: input.listingTypeId,
    price: input.price,
    buyerFreeShipping: input.buyerFreeShipping,
    dimensions: input.dimensions!,
    sellerReputation: input.sellerReputation,
    pinnedShipping: input.pinnedShipping
  });

  return evaluateQuote(quote, input, input.price);
}

export async function evaluateMlPriceScenarios(
  input: Omit<MlPriceEvaluationInput, "listingTypeId">
): Promise<CalculatedMlPricingScenario[]> {
  return Promise.all(
    (["gold_special", "gold_pro"] as const).map((listingTypeId) =>
      evaluateMlPriceScenario({ ...input, listingTypeId })
    )
  );
}

// O ponto fixo (price = custo + taxas(price) + margem%*price) converge por
// contracao, mas devagar perto do centavo final - em produtos reais (ML
// Premium, comissao mais alta que o Classico) medimos casos legitimos
// precisando de 11 chamadas pra fechar a margem no centavo certo. Um teto
// generoso evita cortar essas convergencias lentas por um triz; a deteccao
// de ciclo abaixo continua sendo a garantia real contra looping infinito
// (taxas com degrau podem fazer o preco alternar entre dois valores pra
// sempre, sem nunca convergir por mais iteracoes que se dê).
const MAX_CONVERGENCE_ITERATIONS = 24;

export async function calculateMlPricingScenario(
  input: MlSuggestedPriceInput
): Promise<CalculatedMlPricingScenario> {
  let price = roundMoney(Math.max(input.initialPrice, 0.01));

  const missingContext = missingInputContext(input);
  if (missingContext) {
    return unavailableWithoutQuote(input, price, missingContext);
  }

  let latest: OfficialMlScenarioQuote | null = null;
  let checkingRoundedMarginFloor = false;
  // So rastreia ciclo na fase de busca do ponto fixo - a fase de subida por
  // centavo so soma, nunca repete um preco, entao nao pode ciclar.
  const seenPriceCents = new Map<number, number>();

  for (let iteration = 0; iteration < MAX_CONVERGENCE_ITERATIONS; iteration++) {
    latest = await quoteOfficialMlScenario({
      categoryId: input.categoryId,
      listingTypeId: input.listingTypeId,
      price,
      buyerFreeShipping: input.buyerFreeShipping,
      dimensions: input.dimensions!,
      sellerReputation: input.sellerReputation,
      pinnedShipping: input.pinnedShipping
    });

    const evaluated = evaluateQuote(latest, input, price);
    if (evaluated.quoteConfidence === "unavailable") {
      return evaluated;
    }

    if (checkingRoundedMarginFloor) {
      if (meetsDesiredMargin(evaluated, input.desiredMarginPercent)) {
        return evaluated;
      }
      price = roundMoney(price + 0.01);
      continue;
    }

    const nextPrice = roundMoney(
      input.cost +
        latest.saleFeeAmount! +
        latest.shippingCostAmount! +
        evaluated.taxAmount! +
        evaluated.extraFeeAmount! +
        price * input.desiredMarginPercent / 100
    );

    if (toCents(nextPrice) === toCents(price)) {
      if (meetsDesiredMargin(evaluated, input.desiredMarginPercent)) {
        return evaluated;
      }
      checkingRoundedMarginFloor = true;
      price = roundMoney(price + 0.01);
      continue;
    }

    const nextPriceCents = toCents(nextPrice);
    if (seenPriceCents.has(nextPriceCents)) {
      return unavailableFromQuote(
        latest,
        `ciclo de preco detectado (R$ ${nextPrice.toFixed(2)} se repete) - ` +
          "a margem desejada nao converge para este produto"
      );
    }
    seenPriceCents.set(toCents(price), iteration);
    price = Math.max(nextPrice, 0.01);
  }

  return unavailableFromQuote(
    latest!,
    `não houve convergência após ${MAX_CONVERGENCE_ITERATIONS} iterações`
  );
}

function evaluateQuote(
  quote: OfficialMlScenarioQuote,
  input: Pick<
    MlPriceEvaluationInput,
    "buyerFreeShipping" | "cost" | "taxPercent" | "extraPercent" | "extraFixedFee"
  >,
  price: number
): CalculatedMlPricingScenario {
  if (!input.buyerFreeShipping && quote.mandatoryFreeShipping) {
    return unavailableFromQuote(
      quote,
      "frete grátis obrigatório para o preço e contexto informados"
    );
  }

  if (quote.saleFeeAmount === null || quote.shippingCostAmount === null) {
    return unavailableFromQuote(
      quote,
      quote.missingContext ? null : "cotação oficial incompleta"
    );
  }

  const netReceivable = roundMoney(
    price - quote.saleFeeAmount - quote.shippingCostAmount
  );
  const taxAmount = roundMoney(price * input.taxPercent / 100);
  const extraFeeAmount = roundMoney(
    price * input.extraPercent / 100 + input.extraFixedFee
  );
  const netProfit = roundMoney(
    netReceivable - input.cost - taxAmount - extraFeeAmount
  );
  const netMarginPercent = roundPercent(netProfit / price * 100);

  return {
    ...quote,
    suggestedPrice: price,
    quoteConfidence: "official",
    taxAmount,
    extraFeeAmount,
    netReceivable,
    netProfit,
    netMarginPercent
  };
}

function unavailableWithoutQuote(
  input: Pick<
    MlPriceEvaluationInput,
    "categoryId" | "listingTypeId" | "buyerFreeShipping" | "dimensions" | "sellerReputation"
  >,
  price: number,
  missingContext: string
): CalculatedMlPricingScenario {
  const quoteMetadata = JSON.stringify({
    request: {
      categoryId: input.categoryId,
      price,
      listingTypeId: input.listingTypeId,
      buyerFreeShipping: input.buyerFreeShipping,
      dimensions: input.dimensions,
      sellerReputation: input.sellerReputation
    },
    quote: null
  });

  return {
    listingTypeId: input.listingTypeId,
    buyerFreeShipping: input.buyerFreeShipping,
    mandatoryFreeShipping: false,
    saleFeeAmount: null,
    percentageFee: null,
    fixedFeeAmount: null,
    shippingCostAmount: null,
    billableWeightG: null,
    shippingDiscountRate: null,
    shippingDiscountType: null,
    shippingPromotedAmount: null,
    quoteSource: "official_api",
    quotedAt: new Date().toISOString(),
    missingContext,
    quoteMetadata,
    suggestedPrice: null,
    quoteConfidence: "unavailable",
    taxAmount: null,
    extraFeeAmount: null,
    netReceivable: null,
    netProfit: null,
    netMarginPercent: null
  };
}

function unavailableFromQuote(
  quote: OfficialMlScenarioQuote,
  diagnostic: string | null
): CalculatedMlPricingScenario {
  return {
    ...quote,
    missingContext: diagnostic
      ? appendDiagnostic(quote.missingContext, diagnostic)
      : quote.missingContext,
    suggestedPrice: null,
    quoteConfidence: "unavailable",
    taxAmount: null,
    extraFeeAmount: null,
    netReceivable: null,
    netProfit: null,
    netMarginPercent: null
  };
}

function appendDiagnostic(current: string | null, diagnostic: string) {
  return current ? `${current}; ${diagnostic}` : diagnostic;
}

function missingInputContext(
  input: Pick<MlPriceEvaluationInput, "categoryId" | "dimensions">
) {
  if (!input.categoryId.trim()) return "categoria do produto ausente";
  if (!input.dimensions) return "dimensões do produto ausentes";
  return null;
}

function meetsDesiredMargin(
  scenario: Pick<CalculatedMlPricingScenario, "netProfit" | "suggestedPrice">,
  desiredMarginPercent: number
) {
  return (
    toCents(scenario.netProfit!) * 100 >=
    toCents(scenario.suggestedPrice!) * desiredMarginPercent
  );
}

function roundMoney(value: number) {
  return Number(value.toFixed(2));
}

function roundPercent(value: number) {
  return Number(value.toFixed(2));
}

function toCents(value: number) {
  return Math.round(value * 100);
}
