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
  // Cotacao de frete reaproveitada (dimensoes e preco iguais, <24h).
  pinnedShipping?: CachedShippingQuote | null;
};

// Nucleo compartilhado por calculateMlPricingScenario (alvo: margem) e
// calculateMlPricingScenarioForReceivable (alvo: valor liquido) - ambos
// cotam o MESMO preco na mesma API oficial, so o criterio de parada muda.
type MlConvergenceInput = Omit<MlPriceEvaluationInput, "price">;

export type MlSuggestedPriceInput = MlConvergenceInput & {
  initialPrice: number;
  desiredMarginPercent: number;
};

export type MlReceivableTargetInput = MlConvergenceInput & {
  initialPrice: number;
  desiredNetReceivable: number;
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
    pinnedShipping: pinnedShippingAtPrice(input.pinnedShipping, input.price)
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
// sempre, sem nunca convergir por mais iteracoes que se dê) - hoje ela nao
// aborta, resolve o ciclo pelo maior preco dele (ver comentario la).
const MAX_CONVERGENCE_ITERATIONS = 24;

export async function calculateMlPricingScenario(
  input: MlSuggestedPriceInput
): Promise<CalculatedMlPricingScenario> {
  return convergeMlPricingScenario(
    input,
    input.initialPrice,
    (price, quote, evaluated) =>
      input.cost +
      quote.saleFeeAmount! +
      quote.shippingCostAmount! +
      evaluated.taxAmount! +
      evaluated.extraFeeAmount! +
      price * input.desiredMarginPercent / 100,
    (evaluated) => meetsDesiredMargin(evaluated, input.desiredMarginPercent)
  );
}

// Preco minimo tal que netReceivable >= desiredNetReceivable (o valor
// liquido nunca fica menor que o digitado, so possivelmente um pouco maior
// por causa de arredondamento em centavos - mesmo principio de protecao de
// piso usado pra margem). Custo NAO participa desta formula - o valor
// desejado e o proprio alvo, nao depende de margem sobre custo.
export async function calculateMlPricingScenarioForReceivable(
  input: MlReceivableTargetInput
): Promise<CalculatedMlPricingScenario> {
  return convergeMlPricingScenario(
    input,
    input.initialPrice,
    (price, quote, evaluated) =>
      input.desiredNetReceivable +
      quote.saleFeeAmount! +
      quote.shippingCostAmount! +
      evaluated.taxAmount! +
      evaluated.extraFeeAmount!,
    (evaluated) => meetsDesiredReceivable(evaluated, input.desiredNetReceivable)
  );
}

async function convergeMlPricingScenario(
  input: MlConvergenceInput,
  initialPrice: number,
  computeNextPrice: (
    price: number,
    quote: OfficialMlScenarioQuote,
    evaluated: CalculatedMlPricingScenario
  ) => number,
  meetsTarget: (evaluated: CalculatedMlPricingScenario) => boolean
): Promise<CalculatedMlPricingScenario> {
  let price = roundMoney(Math.max(initialPrice, 0.01));

  const missingContext = missingInputContext(input);
  if (missingContext) {
    return unavailableWithoutQuote(input, price, missingContext);
  }

  // A convergencia cota varios precos ate fechar a margem, e cada cotacao traz o
  // frete/taxa daquele preco - inclusive dos dois lados de um degrau. Guardar
  // esses pontos e de graca (ja foram pagos) e e o que permite a planilha fazer
  // frete e taxa fixa reagirem ao preco, em vez de congelar um lado do degrau.
  const path: QuotePathPoint[] = [];
  const done = async (scenario: CalculatedMlPricingScenario) => withQuotePath(
    scenario,
    scenario.quoteConfidence === "official" ? await refineStepBoundaries(input, path) : path
  );
  let latest: OfficialMlScenarioQuote | null = null;
  let checkingRoundedFloor = false;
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
      pinnedShipping: pinnedShippingAtPrice(input.pinnedShipping, price)
    });

    // Frete gratis obrigatorio depende do PRECO, e o preco so e conhecido no
    // fim: vetar durante a busca matava cenario que existe, porque a semente
    // (preco atual / mediana do mercado) pode estar acima do piso do ML mesmo
    // quando o preco-alvo cai bem abaixo dele. O veto vale no preco final.
    const evaluated = evaluateQuote(latest, input, price, true);
    if (evaluated.quoteConfidence === "unavailable") {
      return done(evaluated);
    }
    if (latest.saleFeeAmount !== null && latest.shippingCostAmount !== null) {
      path.push({
        price,
        saleFeeAmount: latest.saleFeeAmount,
        fixedFeeAmount: latest.fixedFeeAmount ?? 0,
        shippingCostAmount: latest.shippingCostAmount
      });
    }

    if (checkingRoundedFloor) {
      if (meetsTarget(evaluated)) {
        return done(vetoMandatoryFreeShipping(evaluated, input));
      }
      price = roundMoney(price + 0.01);
      continue;
    }

    const nextPrice = roundMoney(computeNextPrice(price, latest, evaluated));

    if (toCents(nextPrice) === toCents(price)) {
      if (meetsTarget(evaluated)) {
        return done(vetoMandatoryFreeShipping(evaluated, input));
      }
      checkingRoundedFloor = true;
      price = roundMoney(price + 0.01);
      continue;
    }

    const nextPriceCents = toCents(nextPrice);
    const cycleStart = seenPriceCents.get(nextPriceCents);
    if (cycleStart != null) {
      // Ciclo NAO significa "sem resposta". Um degrau de frete/comissao (o do ML
      // em R$150, por exemplo) faz o preco alternar sem nunca fechar a margem
      // EXATA - mas a margem desejada e piso, nao igualdade. No MAIOR preco do
      // ciclo a conta pede um valor menor ou igual a ele proprio, e isso e
      // exatamente "as taxas cotadas nesse preco ja cabem na margem": ele atende
      // o alvo. Entao retoma dali pela mesma fase de subida por centavo usada
      // quando o ponto fixo e alcancado sem bater o alvo.
      // Teto conhecido: devolve o maior preco do ciclo, nao o menor preco valido
      // (que fica no proprio degrau, alguns centavos abaixo) - achar esse minimo
      // exigiria uma busca binaria e ~8 cotacoes a mais por produto.
      price = highestPriceInCycle(seenPriceCents, cycleStart, price);
      checkingRoundedFloor = true;
      continue;
    }
    seenPriceCents.set(toCents(price), iteration);
    price = Math.max(nextPrice, 0.01);
  }

  return done(unavailableFromQuote(
    latest!,
    `não houve convergência após ${MAX_CONVERGENCE_ITERATIONS} iterações`
  ));
}

// A convergencia deixa o degrau entre dois precos cotados, e essa janela pode ser
// larga: no Fellas o Classico foi cotado a R$148,76 (14%) e R$158,52 (12%), quase
// R$10 de incerteza. Escolher um dos extremos faz a planilha divergir da tela pra
// qualquer preco no meio - e a tela e a referencia. Entao, quando ha degrau, o
// motor faz uma busca binaria em centavos dentro da janela ate comprovar dois
// precos adjacentes em faixas diferentes. Assim a fronteira deixa de ser
// estimativa e passa a ser a resposta do proprio ML.
const MAX_COTACOES_DE_REFINAMENTO = 12;

async function refineStepBoundaries(
  input: MlConvergenceInput,
  path: QuotePathPoint[]
): Promise<QuotePathPoint[]> {
  const ordered = [...path].sort((a, b) => a.price - b.price);
  const refinado = [...path];
  const known = new Map(path.map((point) => [toCents(point.price), point]));
  const queue: Array<{ inferior: QuotePathPoint; superior: QuotePathPoint; tentarRedondo: boolean }> = [];
  for (let i = 1; i < ordered.length; i++) {
    if (!mesmaFaixa(ordered[i - 1], ordered[i])) {
      queue.push({ inferior: ordered[i - 1], superior: ordered[i], tentarRedondo: true });
    }
  }
  let budget = MAX_COTACOES_DE_REFINAMENTO;

  const quotePoint = async (priceCents: number) => {
    const cached = known.get(priceCents);
    if (cached) return cached;
    if (budget <= 0) return null;
    budget--;
    const preco = roundMoney(priceCents / 100);
      const quote = await quoteOfficialMlScenario({
        categoryId: input.categoryId,
        listingTypeId: input.listingTypeId,
        price: preco,
        buyerFreeShipping: input.buyerFreeShipping,
        dimensions: input.dimensions!,
        sellerReputation: input.sellerReputation,
        pinnedShipping: pinnedShippingAtPrice(input.pinnedShipping, preco)
      });
    if (quote.saleFeeAmount === null || quote.shippingCostAmount === null) return null;
    const ponto = {
        price: preco,
        saleFeeAmount: quote.saleFeeAmount,
        fixedFeeAmount: quote.fixedFeeAmount ?? 0,
        shippingCostAmount: quote.shippingCostAmount
    };
    known.set(priceCents, ponto);
    refinado.push(ponto);
    return ponto;
  };

  while (queue.length && budget > 0) {
    const { inferior, superior, tentarRedondo } = queue.shift()!;
    const inferiorCents = toCents(inferior.price);
    const superiorCents = toCents(superior.price);
    if (superiorCents - inferiorCents <= 1 || mesmaFaixa(inferior, superior)) continue;

    const redondo = tentarRedondo ? precoRedondoEntre(inferior.price, superior.price) : null;
    const probeCents = redondo == null
      ? [Math.floor((inferiorCents + superiorCents) / 2)]
      : [toCents(redondo) - 1, toCents(redondo)];
    const probes = (await Promise.all(
      probeCents
        .filter((cents) => cents > inferiorCents && cents < superiorCents)
        .map(quotePoint)
    )).filter((point): point is QuotePathPoint => point !== null);
    const points = [inferior, ...probes, superior]
      .sort((a, b) => a.price - b.price)
      .filter((point, index, all) => index === 0 || toCents(point.price) !== toCents(all[index - 1].price));

    // Se apareceu uma terceira faixa, os dois intervalos diferentes entram na
    // mesma fila. O orçamento e global para o cenário inteiro.
    for (let i = 1; i < points.length; i++) {
      if (!mesmaFaixa(points[i - 1], points[i])
        && toCents(points[i].price) - toCents(points[i - 1].price) > 1) {
        queue.push({ inferior: points[i - 1], superior: points[i], tentarRedondo: false });
      }
    }
  }
  return refinado;
}

// Faixa de comissao do ML muda em pontos percentuais (12% -> 14%, 12,5% -> 16,5%);
// meio ponto de tolerancia separa isso do ruido de arredondar a taxa em centavos.
const TOLERANCIA_DE_FAIXA = 0.005;

function mesmaFaixa(a: QuotePathPoint, b: QuotePathPoint) {
  const taxa = (point: QuotePathPoint) =>
    (point.saleFeeAmount - point.fixedFeeAmount) / point.price;
  return toCents(a.fixedFeeAmount) === toCents(b.fixedFeeAmount)
    && toCents(a.shippingCostAmount) === toCents(b.shippingCostAmount)
    && Math.abs(taxa(a) - taxa(b)) < TOLERANCIA_DE_FAIXA;
}

function precoRedondoEntre(menor: number, maior: number) {
  for (const passo of [50, 25, 10, 5, 1]) {
    const candidato = Math.floor(menor / passo) * passo + passo;
    if (candidato > menor && candidato < maior) return candidato;
  }
  return null;
}

export type QuotePathPoint = {
  price: number;
  saleFeeAmount: number;
  fixedFeeAmount: number;
  shippingCostAmount: number;
};

// Acrescenta o caminho cotado ao quoteMetadata sem tocar no {request, quote} que
// ja estava la (a rota copia esse mesmo JSON pra PricingProductResult.rawMarketplaceFee,
// de onde a planilha le - por isso nao precisa de campo novo no schema).
function withQuotePath(
  scenario: CalculatedMlPricingScenario,
  path: QuotePathPoint[]
): CalculatedMlPricingScenario {
  if (!path.length) return scenario;
  try {
    const parsed = JSON.parse(scenario.quoteMetadata) as Record<string, unknown>;
    return { ...scenario, quoteMetadata: JSON.stringify({ ...parsed, path }) };
  } catch {
    return scenario;
  }
}

function pinnedShippingAtPrice(
  pinnedShipping: CachedShippingQuote | null | undefined,
  price: number
) {
  return pinnedShipping && toCents(pinnedShipping.quotedPrice) === toCents(price)
    ? pinnedShipping
    : null;
}

// Maior preco entre os que fazem parte do ciclo (os visitados a partir da
// primeira ocorrencia do preco repetido) - os anteriores sao so a aproximacao
// ate cair nele, e usar o maior deles devolveria um preco alto demais.
function highestPriceInCycle(
  seenPriceCents: Map<number, number>,
  cycleStart: number,
  currentPrice: number
) {
  let highestCents = toCents(currentPrice);
  for (const [priceCents, iteration] of seenPriceCents) {
    if (iteration >= cycleStart && priceCents > highestCents) highestCents = priceCents;
  }
  return roundMoney(highestCents / 100);
}

const MANDATORY_FREE_SHIPPING_DIAGNOSTIC =
  "frete grátis obrigatório para o preço e contexto informados";

// Veto aplicado so no preco final da convergencia (ver comentario la).
function vetoMandatoryFreeShipping(
  evaluated: CalculatedMlPricingScenario,
  input: Pick<MlPriceEvaluationInput, "buyerFreeShipping">
): CalculatedMlPricingScenario {
  return !input.buyerFreeShipping && evaluated.mandatoryFreeShipping
    ? unavailableFromQuote(evaluated, MANDATORY_FREE_SHIPPING_DIAGNOSTIC)
    : evaluated;
}

function evaluateQuote(
  quote: OfficialMlScenarioQuote,
  input: Pick<
    MlPriceEvaluationInput,
    "buyerFreeShipping" | "cost" | "taxPercent" | "extraPercent" | "extraFixedFee"
  >,
  price: number,
  adiarVetoDeFreteObrigatorio = false
): CalculatedMlPricingScenario {
  if (!adiarVetoDeFreteObrigatorio && !input.buyerFreeShipping && quote.mandatoryFreeShipping) {
    return unavailableFromQuote(quote, MANDATORY_FREE_SHIPPING_DIAGNOSTIC);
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

function meetsDesiredReceivable(
  scenario: Pick<CalculatedMlPricingScenario, "netReceivable" | "taxAmount" | "extraFeeAmount">,
  desiredNetReceivable: number
) {
  // netReceivable so subtrai comissao + frete (ver evaluateQuote) - imposto e
  // taxa extra ainda nao foram descontados dele. O que o vendedor realmente
  // leva pra casa e netReceivable menos esses dois, entao o criterio de
  // parada precisa comparar essa quantia, nao netReceivable puro - senao,
  // com taxPercent/extraPercent > 0, a fase de ajuste por centavo
  // (checkingRoundedFloor) pode parar cedo demais, entregando um preco cujo
  // recebivel liquido de verdade fica abaixo do valor desejado.
  const trueTakeHome = scenario.netReceivable! - scenario.taxAmount! - scenario.extraFeeAmount!;
  return toCents(trueTakeHome) >= toCents(desiredNetReceivable);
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
