import type ExcelJS from "exceljs";
import type { PricingDecisionInput } from "@/lib/pricing-decision-view";
import type { ShopeePricingTableResult } from "@/components/ShopeePricingTable";
import { shopeeFeeBands } from "@/lib/shopee-pricing";
import type { TikTokPricingTableResult } from "@/components/TikTokPricingTable";

// A planilha e viva: o cliente troca o "Preco de venda" e taxas/recebe/lucro/margem
// recalculam sozinhos no Excel/Google Sheets. Pra isso a comissao precisa virar
// PERCENTUAL (reage ao preco), nao o valor congelado da cotacao - por isso ela e
// DERIVADA do proprio valor persistido:
//   comissao% = (taxa total do marketplace - taxa fixa) / preco
// Assim, no preco original, a soma das taxas da exatamente o mesmo numero que a
// tela mostra (nunca recalcula por conta propria); fora dele, o cliente ve o efeito.
// Frete e taxa fixa acompanham a faixa de preco quando a convergencia do motor
// cotou os dois lados de um degrau (ver PriceSegment abaixo); fora do intervalo
// cotado valem os da ponta mais proxima, e mudanca grande de preco pede uma
// cotacao nova na tela.

// Faixa de preco em que frete/taxa fixa/comissao valem, extraida das cotacoes
// que a convergencia do motor ja pagou (ver spec de frete-por-faixa). Uma
// faixa so = produto que nao cruzou degrau nenhum: a planilha sai igual a antes.
export type PriceSegment = {
  threshold: number;
  commissionRate: number;
  fixedFee: number;
  shipping: number;
};

// Um tipo de anuncio x quem paga o frete. Cada um tem comissao, frete e faixas
// proprios - cotados separadamente na API do ML, por isso nao da pra o cliente
// trocar na mao: tem que vir pronto do banco.
export type SheetScenario = {
  label: string;
  commissionRate: number;
  fixedFee: number;
  shipping: number;
  segments: PriceSegment[];
};

export type PricingSheetRow = {
  sku: string;
  name: string;
  cost: number | null;
  price: number | null;
  commissionRate: number | null;
  fixedFee: number;
  shipping: number;
  taxRate: number;
  extraRate: number;
  extraFixedFee: number;
  // Embalagem, desconto/cupom, TACOS (gasto total com ads / faturamento total),
  // comissao extra do afiliado e a fatia do faturamento que vem de anuncio/afiliado
  // nao existem no banco: saem em 0 e o cliente preenche.
  packagingCost: number;
  discountRate: number;
  adsRate: number;
  adsShare: number;
  affiliateRate: number;
  affiliateShare: number;
  desiredMarginRate: number | null;
  competitorMin: number | null;
  competitorAverage: number | null;
  competitorMax: number | null;
  segments: PriceSegment[];
  scenarios: SheetScenario[];
  selectedScenario: string | null;
  scenarioNote: string | null;
  categoryLabel: string | null;
  categoryConfirmed: boolean;
  categoryNote: string | null;
  // Preco aprovado (editado ou nao) na tela: a planilha mostra esse, sem
  // recalcular pela margem desejada.
  priceLocked?: boolean;
};

type SheetSource = {
  sku: string | null;
  productName: string;
  cost: number | null;
  suggestedPrice: number | null;
  marketplaceFeeTotal: number;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent?: number | null;
  extraPercent?: number | null;
  extraFixedFee?: number | null;
  desiredMarginPercent?: number | null;
  competitorMin?: number | null;
  competitorAverage?: number | null;
  competitorMax?: number | null;
  quotePath?: QuotePathPoint[];
  scenarios?: SheetScenario[];
  selectedScenario?: string | null;
  scenarioNote?: string | null;
  categoryLabel?: string | null;
  categoryConfirmed?: boolean;
  categoryNote?: string | null;
  approvedPrice?: number | null;
};

type QuotePathPoint = {
  price: number;
  saleFeeAmount: number;
  fixedFeeAmount: number;
  shippingCostAmount: number;
};

function toRow(source: SheetSource): PricingSheetRow {
  // Taxas foram cotadas no preco sugerido - a comissao % sai dele, mesmo quando
  // a linha mostra o preco aprovado.
  const price = source.suggestedPrice;
  const fixedFee = source.fixedFeeAmount || 0;
  const row: PricingSheetRow = {
    sku: source.sku ?? "",
    name: source.productName,
    cost: source.cost,
    price,
    commissionRate: price && price > 0 ? (source.marketplaceFeeTotal - fixedFee) / price : null,
    fixedFee,
    shipping: source.shippingCostAmount || 0,
    taxRate: (source.taxPercent || 0) / 100,
    extraRate: (source.extraPercent || 0) / 100,
    extraFixedFee: source.extraFixedFee || 0,
    packagingCost: 0,
    discountRate: 0,
    adsRate: 0,
    adsShare: 0,
    affiliateRate: 0,
    affiliateShare: 0,
    desiredMarginRate: source.desiredMarginPercent != null ? source.desiredMarginPercent / 100 : null,
    competitorMin: source.competitorMin ?? null,
    competitorAverage: source.competitorAverage ?? null,
    competitorMax: source.competitorMax ?? null,
    segments: toSegments(source.quotePath ?? [], price, {
      commissionRate: price && price > 0 ? (source.marketplaceFeeTotal - fixedFee) / price : 0,
      fixedFee,
      shipping: source.shippingCostAmount || 0
    }),
    scenarios: source.scenarios ?? [],
    selectedScenario: source.selectedScenario ?? null,
    scenarioNote: source.scenarioNote ?? null,
    categoryLabel: source.categoryLabel ?? null,
    categoryConfirmed: source.categoryConfirmed ?? true,
    categoryNote: source.categoryNote ?? null
  };
  return source.approvedPrice != null && source.approvedPrice > 0 ? noPrecoAprovado(row, source.approvedPrice) : row;
}

// Taxas e frete da faixa do preco aprovado, no cenario que foi aprovado.
function noPrecoAprovado(row: PricingSheetRow, price: number): PricingSheetRow {
  const cenario = row.scenarios.find((scenario) => scenario.label === row.selectedScenario);
  const segments = cenario
    ? (cenario.segments.length ? cenario.segments : [{ threshold: 0, ...cenario }])
    : row.segments;
  const faixa = segmentAt(segments, price, row);
  return {
    ...row,
    price,
    segments,
    commissionRate: faixa.commissionRate,
    fixedFee: faixa.fixedFee,
    shipping: faixa.shipping,
    priceLocked: true
  };
}

export type PersistedScenario = {
  listingTypeId: string;
  buyerShippingStatus: string;
  suggestedPrice: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  quoteMetadata: string | null;
  mandatoryFreeShipping?: boolean;
};

export function scenarioLabel(listingTypeId: string, buyerShippingStatus: string) {
  const anuncio = listingTypeId === "gold_pro" ? "Premium" : "Clássico";
  // Sem virgula: a lista suspensa do Excel separa as opcoes por virgula.
  return `${anuncio} · ${buyerShippingStatus === "free" ? "frete grátis" : "comprador paga frete"}`;
}

// Faltar "comprador paga frete" na lista quase sempre tem uma explicacao boa: o
// ML OBRIGA frete gratis acima de um valor, e ai esse cenario nao existe como
// anuncio - o motor nem chega a salvar. Sem dizer isso, a lista curta parece
// erro nosso.
export function scenarioNoteFor(scenarios: PersistedScenario[]): string | null {
  const vendaveis = scenarios.filter((scenario) => scenario.suggestedPrice != null);
  if (!vendaveis.length) return null;
  if (vendaveis.some((scenario) => scenario.buyerShippingStatus === "paid_by_buyer")) return null;
  return vendaveis.every((scenario) => scenario.mandatoryFreeShipping)
    ? "Neste preço o Mercado Livre exige frete grátis, então \"comprador paga frete\" não existe para este produto — por isso só aparecem as opções com frete grátis."
    : null;
}

// Cenario sem preco fechado nao vira opcao - oferecer na lista suspensa um
// cenario que o ML recusou (frete gratis obrigatorio, por exemplo) seria
// convidar o cliente a escolher algo que nao existe.
export function toSheetScenarios(scenarios: PersistedScenario[]): SheetScenario[] {
  return scenarios
    .filter((scenario) => scenario.suggestedPrice != null && scenario.suggestedPrice > 0)
    .sort((a, b) => scenarioLabel(a.listingTypeId, a.buyerShippingStatus)
      .localeCompare(scenarioLabel(b.listingTypeId, b.buyerShippingStatus), "pt-BR"))
    .map((scenario) => {
      const price = scenario.suggestedPrice!;
      const fixedFee = scenario.fixedFeeAmount || 0;
      const quoted = {
        commissionRate: ((scenario.marketplaceFeeAmount || 0) - fixedFee) / price,
        fixedFee,
        shipping: scenario.shippingCostAmount || 0
      };
      return {
        label: scenarioLabel(scenario.listingTypeId, scenario.buyerShippingStatus),
        ...quoted,
        segments: toSegments(quotePathFrom(scenario.quoteMetadata), price, quoted)
      };
    });
}

// Agrupa os precos cotados por (taxa fixa, frete, comissao%) - os TRES mudam por
// faixa de preco no ML. A comissao entrou nessa lista depois de um caso real:
// no Fellas, o Premium cobra 12,5% a partir de ~R$153 e 16,5% abaixo disso,
// enquanto o frete fica igual nos dois lados. Tratar a comissao como constante
// fazia o preco-alvo prometer R$146,39 num ponto onde a comissao ja e outra.
// O segmento que contem o preco cotado recebe os valores da PROPRIA linha, pra
// planilha continuar reproduzindo a tela centavo a centavo nesse preco.
function toSegments(
  path: QuotePathPoint[],
  quotedPrice: number | null,
  quoted: { commissionRate: number; fixedFee: number; shipping: number }
): PriceSegment[] {
  if (path.length < 2 || quotedPrice == null || quotedPrice <= 0) return [];
  const ordered = [...path].sort((a, b) => a.price - b.price);
  const segments: PriceSegment[] = [];
  for (const point of ordered) {
    const last = segments[segments.length - 1];
    const fixedFee = point.fixedFeeAmount;
    const shipping = point.shippingCostAmount;
    const commissionRate = (point.saleFeeAmount - fixedFee) / point.price;
    // Meio ponto percentual de tolerancia: as faixas do ML mudam em pontos
    // (12% -> 14%), e o resto e ruido de arredondar a taxa em centavos.
    if (last
      && toCents(last.fixedFee) === toCents(fixedFee)
      && toCents(last.shipping) === toCents(shipping)
      && Math.abs(last.commissionRate - commissionRate) < 0.005) continue;
    segments.push({
      threshold: segments.length === 0 ? 0 : point.price,
      commissionRate,
      fixedFee,
      shipping
    });
  }
  if (segments.length < 2) return [];
  const atQuoted = [...segments].reverse().find((segment) => quotedPrice >= segment.threshold);
  if (atQuoted) Object.assign(atQuoted, quoted);
  return segments;
}

function toCents(value: number) {
  return Math.round(value * 100);
}

// A planilha mostra TODOS os produtos ja precificados do projeto, nao so os da
// ultima rodada: reprecificar 2 produtos nao pode fazer os outros 12 sumirem do
// arquivo (era o comportamento anterior, da spec de 2026-08-17). Para cada
// produto vale o resultado mais recente COM preco; produto que nunca fechou
// preco aparece assim mesmo, com o ultimo resultado, pra ninguem sumir da lista.
export function latestResultPerProduct<
  T extends {
    productReviewId?: string | null;
    sku?: string | null;
    productName: string;
    suggestedPrice: number | null;
    createdAt: Date;
  }
>(results: T[]): T[] {
  const porProduto = new Map<string, T>();
  for (const result of [...results].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    const chave = result.productReviewId || result.sku || result.productName;
    const atual = porProduto.get(chave);
    if (!atual) porProduto.set(chave, result);
    else if (atual.suggestedPrice == null && result.suggestedPrice != null) porProduto.set(chave, result);
  }
  return [...porProduto.values()].sort((a, b) =>
    (a.sku || a.productName).localeCompare(b.sku || b.productName, "pt-BR")
  );
}

type MlSheetInput = PricingDecisionInput & {
  sku: string | null;
  productName: string;
  fixedFeeAmount: number | null;
  rawMarketplaceFee?: string | null;
  competitorMin?: number | null;
  competitorMax?: number | null;
  listingTypeId?: string | null;
  buyerFreeShipping?: boolean;
  scenarios?: PersistedScenario[];
  categoryName?: string | null;
  categoryStatus?: string | null;
  categorySuggestions?: string | null;
  approvedPrice?: number | null;
};

// No ML o sale_fee_amount ja inclui a taxa fixa (sale_fee_details.fixed_fee) -
// e so ele que a tela subtrai (toPricingDecision).
export function buildMlSheetRow(result: MlSheetInput): PricingSheetRow {
  const scenarios = toSheetScenarios(result.scenarios ?? []);
  const escolhido = result.listingTypeId
    ? scenarioLabel(result.listingTypeId, result.buyerFreeShipping ? "free" : "paid_by_buyer")
    : null;
  return toRow({
    ...result,
    scenarios,
    scenarioNote: scenarioNoteFor(result.scenarios ?? []),
    ...categoriaDaLinha(result),
    // Se o cenario que a rodada escolheu nao sobreviveu (o ML recusou), a lista
    // abre no primeiro disponivel em vez de mostrar uma opcao que nao existe.
    selectedScenario: scenarios.some((scenario) => scenario.label === escolhido)
      ? escolhido
      : scenarios[0]?.label ?? null,
    marketplaceFeeTotal: result.marketplaceFeeAmount || 0,
    // A rota copia o quoteMetadata do cenario escolhido pra rawMarketplaceFee, e
    // e la que o motor guarda o caminho de precos que ele cotou.
    quotePath: quotePathFrom(result.rawMarketplaceFee)
  });
}

// A comissao inteira depende da categoria, e ela pode ser um palpite: quando
// ninguem confirmou, o ML so adivinhou pelo nome do produto - nos bones do Fellas
// a segunda sugestao era "Aguas Minerais". Sem marcar isso, a planilha entrega 14
// linhas com a mesma cara de confiavel.
const STATUS_CONFIRMADOS = new Set(["confirmed_listing", "confirmed_catalog", "confirmed_manual"]);

function categoriaDaLinha(result: {
  categoryName?: string | null;
  categoryStatus?: string | null;
  categorySuggestions?: string | null;
}) {
  const nome = result.categoryName?.trim() || null;
  const confirmada = STATUS_CONFIRMADOS.has(result.categoryStatus ?? "");
  if (!nome && !result.categoryStatus) return { categoryLabel: null, categoryConfirmed: true, categoryNote: null };
  if (confirmada) {
    return {
      categoryLabel: nome,
      categoryConfirmed: true,
      categoryNote: "Categoria confirmada — a comissão desta linha vale."
    };
  }
  const outras = outrasSugestoes(result.categorySuggestions);
  return {
    categoryLabel: nome,
    categoryConfirmed: false,
    categoryNote: "ATENÇÃO: ninguém confirmou esta categoria — o Mercado Livre apenas adivinhou pelo nome do produto. "
      + "A comissão, e portanto a margem desta linha, dependem dela. Confirme a categoria na tela do produto antes de decidir o preço."
      + (outras ? `\n\nOutras opções que o ML devolveu: ${outras}.` : "")
  };
}

function outrasSugestoes(value: string | null | undefined) {
  if (!value) return "";
  try {
    const parsed = JSON.parse(value) as { categoryName?: string; categoryId?: string }[];
    return Array.isArray(parsed)
      ? parsed.slice(1).map((item) => `${item.categoryName ?? "?"} (${item.categoryId ?? "?"})`).join(", ")
      : "";
  } catch {
    return "";
  }
}

function quotePathFrom(value: string | null | undefined): QuotePathPoint[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as { path?: unknown };
    if (!Array.isArray(parsed.path)) return [];
    return parsed.path.filter((point): point is QuotePathPoint =>
      typeof point?.price === "number" && point.price > 0 &&
      typeof point?.saleFeeAmount === "number" &&
      typeof point?.fixedFeeAmount === "number" &&
      typeof point?.shippingCostAmount === "number"
    );
  } catch {
    return [];
  }
}

type MarketplaceSheetInput = {
  sku: string | null;
  productName: string;
  cost: number | null;
  suggestedPrice: number | null;
  marketplaceFeeAmount: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  taxPercent: number | null;
  extraPercent: number | null;
  extraFixedFee: number | null;
  rawMarketplaceFee: string | null;
  desiredMarginPercent?: number | null;
  competitorMin?: number | null;
  competitorAverage?: number | null;
  competitorMax?: number | null;
};

// Shopee e TikTok compoem a taxa igual (persistedPresentation dos dois): o
// breakdown salvo em rawMarketplaceFee manda, senao taxa variavel + taxa fixa.
function buildMarketplaceSheetRow(result: MarketplaceSheetInput): PricingSheetRow {
  const breakdownCents = feeBreakdownCents(result.rawMarketplaceFee);
  return toRow({
    ...result,
    marketplaceFeeTotal: breakdownCents != null
      ? breakdownCents / 100
      : (result.marketplaceFeeAmount || 0) + (result.fixedFeeAmount || 0)
  });
}

function feeBreakdownCents(value: string | null) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const total = parsed.totalFeeCents;
    return Number.isSafeInteger(total) && (total as number) >= 0 ? (total as number) : null;
  } catch {
    return null;
  }
}

type ShopeeSheetInput = Omit<ShopeePricingTableResult, "productReview" | "id" | "productReviewId" | "pricingRun">
  & { desiredMarginPercent?: number | null; pricingRun?: { sellerType: string | null } | null; approvedPrice?: number | null };
type TikTokSheetInput = Omit<TikTokPricingTableResult, "productReview" | "id" | "productReviewId">
  & { desiredMarginPercent?: number | null; approvedPrice?: number | null };

// Shopee nao cota nada: comissao e taxa fixa saem da tabela por faixa de preco
// (shopeeFeeBands), entao as faixas valem em QUALQUER preco - diferente do ML,
// onde so se conhece o degrau que a convergencia cotou. O frete e o do vendedor
// e nao muda com a faixa.
export function buildShopeeSheetRow(result: ShopeeSheetInput): PricingSheetRow {
  const row = buildMarketplaceSheetRow(result);
  if (row.price == null || row.price <= 0) return row;
  const segments = shopeeFeeBands(result.pricingRun?.sellerType)
    .map((band) => ({ ...band, shipping: row.shipping }));
  const atual = segmentAt(segments, row.price, row);
  return { ...row, commissionRate: atual.commissionRate, fixedFee: atual.fixedFee, segments };
}

export const buildTikTokSheetRow: (result: TikTokSheetInput) => PricingSheetRow = buildMarketplaceSheetRow;

const MONEY = 'R$ #,##0.00';
const PERCENT = "0.00%";
const ROAS = '0.00"x"';

type Role = "id" | "premissa" | "edit" | "calc" | "mercado" | "categoria";

const COLUMNS: { header: string; key: string; width: number; numFmt?: string; role: Role }[] = [
  { header: "SKU", key: "sku", width: 16, role: "id" },
  { header: "Nome", key: "name", width: 38, role: "id" },
  { header: "Categoria", key: "categoryLabel", width: 26, role: "categoria" },
  { header: "Cenário", key: "selectedScenario", width: 26, role: "edit" },
  { header: "Custo", key: "cost", width: 12, numFmt: MONEY, role: "premissa" },
  { header: "Embalagem", key: "packagingCost", width: 12, numFmt: MONEY, role: "premissa" },
  { header: "Comissão", key: "commissionRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Taxa fixa", key: "fixedFee", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Frete", key: "shipping", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Impostos", key: "taxRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Extras %", key: "extraRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Extra fixo", key: "extraFixedFee", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Desconto/cupom %", key: "discountRate", width: 13, numFmt: PERCENT, role: "premissa" },
  { header: "Anúncio (% do preço)", key: "adsRate", width: 13, numFmt: PERCENT, role: "premissa" },
  { header: "Preço de venda", key: "price", width: 16, numFmt: MONEY, role: "edit" },
  { header: "Total de taxas", key: "fees", width: 14, numFmt: MONEY, role: "calc" },
  { header: "Recebe", key: "receives", width: 13, numFmt: MONEY, role: "calc" },
  { header: "Lucro", key: "profit", width: 13, numFmt: MONEY, role: "calc" },
  { header: "Margem", key: "marginPercent", width: 11, numFmt: PERCENT, role: "calc" },
  { header: "Margem desejada", key: "desiredMarginRate", width: 16, numFmt: PERCENT, role: "premissa" },
  { header: "Preço mínimo (lucro zero)", key: "minimumPrice", width: 16, numFmt: MONEY, role: "calc" },
  { header: "Preço p/ margem desejada", key: "targetPrice", width: 20, numFmt: MONEY, role: "calc" },
  { header: "ROAS mínimo", key: "roasMin", width: 13, numFmt: ROAS, role: "calc" },
  { header: "% faturamento via anúncio", key: "adsShare", width: 15, numFmt: PERCENT, role: "premissa" },
  { header: "ROAS objetivo", key: "roasGoal", width: 13, numFmt: ROAS, role: "calc" },
  { header: "Comissão afiliado %", key: "affiliateRate", width: 14, numFmt: PERCENT, role: "premissa" },
  { header: "% faturamento via afiliado", key: "affiliateShare", width: 15, numFmt: PERCENT, role: "premissa" },
  { header: "Margem via afiliado", key: "affiliateMargin", width: 14, numFmt: PERCENT, role: "calc" },
  { header: "Concorrente mín.", key: "competitorMin", width: 15, numFmt: MONEY, role: "mercado" },
  { header: "Concorrente médio", key: "competitorAverage", width: 16, numFmt: MONEY, role: "mercado" },
  { header: "Concorrente máx.", key: "competitorMax", width: 15, numFmt: MONEY, role: "mercado" },
  // Auxiliares, sempre escondidas: guardam uma vez so o que a formula de preco-alvo
  // repetia em cada faixa. Sem elas, produto com muitas faixas e 4 cenarios passava
  // do limite de 8192 caracteres por formula do Excel (Casa Polidor chegou a 12115).
  { header: "aux: alvo bruto", key: "targetRaw", width: 12, numFmt: MONEY, role: "calc" },
  { header: "aux: mínimo bruto", key: "minimumRaw", width: 12, numFmt: MONEY, role: "calc" },
  { header: "aux: % sobre o preço", key: "rateSum", width: 12, numFmt: PERCENT, role: "calc" },
  { header: "aux: custos em R$", key: "fixedSum", width: 12, numFmt: MONEY, role: "calc" },
  // Valor que vale na linha: a celula do produto vazia segue a linha 2 (ver PARAM_KEYS).
  { header: "aux: impostos", key: "efTaxRate", width: 12, numFmt: PERCENT, role: "calc" },
  { header: "aux: anúncio", key: "efAdsRate", width: 12, numFmt: PERCENT, role: "calc" },
  { header: "aux: % via anúncio", key: "efAdsShare", width: 12, numFmt: PERCENT, role: "calc" },
  { header: "aux: margem desejada", key: "efDesiredMarginRate", width: 12, numFmt: PERCENT, role: "calc" },
  { header: "aux: comissão afiliado", key: "efAffiliateRate", width: 12, numFmt: PERCENT, role: "calc" },
  { header: "aux: % via afiliado", key: "efAffiliateShare", width: 12, numFmt: PERCENT, role: "calc" }
];

const COLUNAS_AUXILIARES = ["targetRaw", "minimumRaw", "rateSum", "fixedSum", "efTaxRate", "efAdsRate", "efAdsShare", "efDesiredMarginRate", "efAffiliateRate", "efAffiliateShare"];

// Cabecalho com cor cheia e texto branco, corpo com tom nitido: o cliente tem que
// bater o olho e saber onde pode mexer, sem precisar ler o aviso. O prefixo no
// texto do cabecalho ("Edite:" / "Nao edite:") diz a mesma coisa sem depender de
// enxergar cor - e as colunas de formula ainda sao TRAVADAS de verdade
// (sheet.protect), entao mexer nelas o Excel recusa.
// Letra de cada coluna derivada da ordem de COLUMNS - as formulas referenciam
// COL.price em vez de "$J", entao inserir uma coluna no meio nao quebra nada.
// Passou de 26 colunas: depois do Z vem AA, AB...
function columnLetter(index: number) {
  return (index >= 26 ? String.fromCharCode(64 + Math.floor(index / 26)) : "") + String.fromCharCode(65 + (index % 26));
}

const COL = Object.fromEntries(
  COLUMNS.map((column, index) => [column.key, columnLetter(index)])
) as Record<string, string>;

const HEADER_FILL: Record<Role, string> = {
  id: "FF3F3F46",
  premissa: "FF1F6FB2",
  edit: "FFE8A400",
  calc: "FF6B6B76",
  mercado: "FF6B3FA0"
,
  categoria: "FF7A5C1E"
};

const HEADER_FONT: Record<Role, string> = {
  id: "FFFFFFFF",
  premissa: "FFFFFFFF",
  edit: "FF2B1A00",
  calc: "FFFFFFFF",
  mercado: "FFFFFFFF"
,
  categoria: "FFFFFFFF"
};

const BODY_FILL: Partial<Record<Role, string>> = {
  premissa: "FFD7E8F7",
  edit: "FFFFE38A",
  calc: "FFDDDDE2",
  mercado: "FFE4D8F2"
,
  categoria: "FFFBF3E2"
};

const EDITAVEL: Role[] = ["premissa", "edit", "mercado"];

const HEADER_PREFIX: Partial<Record<Role, string>> = {
  edit: "✏ ",
  premissa: "✏ ",
  calc: "🔒 "
};

const GRID_BORDER = {
  top: { style: "thin", color: { argb: "FFB0B0B8" } },
  left: { style: "thin", color: { argb: "FFB0B0B8" } },
  bottom: { style: "thin", color: { argb: "FFB0B0B8" } },
  right: { style: "thin", color: { argb: "FFB0B0B8" } }
} as const;

// Trechos comuns aos avisos: entre ML e Shopee muda o painel onde vai o ROAS, a
// lista de parametros e o bloco de afiliado.
const AVISO_EDITAR = "✏ AMARELO e AZUL você edita — o amarelo (Preço de venda) é o principal, e os azuis são as premissas. Mudou qualquer uma, a conta refaz sozinha. ";
const AVISO_CUSTOS = "EMBALAGEM sai do lucro junto com o custo. DESCONTO/CUPOM é o % do preço que você banca em cupom ou promoção naquele produto — preencha produto a produto, não segue a linha de parâmetros. PREÇO MÍNIMO é o preço de lucro zero: abaixo dele, prejuízo. ";
const AVISO_TRAVADO = "🔒 CINZA é fórmula e está TRAVADO: o Excel não deixa digitar por cima, para ninguém apagar o cálculo sem querer. Precisa mesmo? Revisão → Desproteger Planilha, sem senha. ";
const avisoParametros = (itens: string) =>
  `LINHA DE PARÂMETROS (logo abaixo deste aviso): ${itens} da aba inteira — troque ali e todas as linhas seguem; o que for digitado direto numa linha vale só para ela. `;
// Loja nova nao tem faturamento pra medir TACOS nem % via anuncio: a coluna vira uma
// reserva escolhida pelo cliente e a meta da campanha e o ROAS minimo. "% via anuncio"
// e "ROAS objetivo" seguem na planilha, escondidas, pra quando houver historico.
const avisoTacos = (painel: string) =>
  "ANÚNCIO (% DO PREÇO) é quanto do preço de venda de cada produto você separa para gastar com anúncio (10% num produto de R$ 80 = R$ 8 por venda; somando as vendas, é 10% do faturamento do mês, o teto de gasto com anúncio): sai do lucro e o preço sobe para cobrir. Loja sem vendas ainda? É uma decisão sua. Já vende? Use o gasto com anúncios ÷ faturamento total da loja de um mês fechado. "
  + `ROAS MÍNIMO = preço ÷ lucro antes do anúncio: use como ${painel}. Abaixo dele, a venda que veio do anúncio dá prejuízo. `;
const AVISO_PRECO = "PREÇO DE VENDA acompanha a margem desejada: troque a margem (na linha de parâmetros ou no produto), o anúncio (% do preço) ou um custo e o preço refaz sozinho. Digitou um preço à mão? Aquela linha fica com o seu preço e a margem passa a ser o resultado. ";

const BANNER = AVISO_EDITAR
  + AVISO_PRECO
  + avisoParametros("impostos, anúncio (% do preço) e margem desejada")
  + AVISO_CUSTOS
  + avisoTacos("meta de ROAS no Mercado Ads")
  + AVISO_TRAVADO
  + "ROXO é o preço da concorrência, só para comparar. "
  + "CATEGORIA EM VERMELHO significa que ninguém confirmou a categoria daquele produto: o Mercado Livre só adivinhou pelo nome, e é a categoria que define a comissão. Confirme na tela do produto antes de decidir o preço dessas linhas. "
  + "A coluna CENÁRIO tem uma lista: troque entre Clássico e Premium, frete grátis ou pago pelo comprador, e comissão, frete, preço e margem passam a ser os daquele tipo de anúncio — tudo já cotado no Mercado Livre, sem precisar gerar de novo. Só aparecem os cenários que o ML aceita para aquele produto. "
  + "Margem — verde: igual ou acima da desejada · amarelo: abaixo da desejada · vermelho: prejuízo. "
  + "\"Preço p/ margem desejada\" diz por quanto vender para bater a margem; ele fica vermelho quando passa do maior concorrente, e o preço de venda fica âmbar quando você passa do mercado. "
  + "Frete e taxa fixa acompanham a faixa de preço dentro do intervalo que foi cotado; fora dele valem os da ponta mais próxima — em mudança grande de preço, refaça a cotação na tela.";

// Na Shopee nao existe cenario (um tipo de anuncio so), a comissao nao depende de
// categoria e o frete gratis ja sai da comissao - colunas que so confundiam.
export const SHOPEE_HIDDEN_COLUMNS = ["categoryLabel", "selectedScenario", "shipping", "adsShare", "roasGoal"];
// Afiliado so na Shopee (no ML a comissao base do afiliado e paga pelo proprio ML);
// no TikTok nem ads nem afiliado foram pedidos.
const COLUNAS_AFILIADO = ["affiliateRate", "affiliateShare", "affiliateMargin"];
export const ML_HIDDEN_COLUMNS = [...COLUNAS_AFILIADO, "adsShare", "roasGoal"];
export const TIKTOK_HIDDEN_COLUMNS = ["adsRate", "roasMin", "adsShare", "roasGoal", ...COLUNAS_AFILIADO];

export const SHOPEE_BANNER = AVISO_EDITAR
  + AVISO_PRECO
  + avisoParametros("impostos, anúncio (% do preço), margem desejada, comissão de afiliado e % via afiliado")
  + AVISO_CUSTOS
  + avisoTacos("meta de ROAS no Shopee Ads")
  + "COMISSÃO AFILIADO % é a comissão extra que você oferece ao afiliado e % FATURAMENTO VIA AFILIADO é quanto do faturamento vem dos links de afiliado, de um mês fechado. A Shopee só cobra a comissão nesses pedidos, sobre o valor sem cupom e sem frete, então o preço reserva a média (comissão × % via afiliado), não a comissão cheia. MARGEM VIA AFILIADO é quanto sobra numa venda que veio do afiliado. "
  + AVISO_TRAVADO
  + "ROXO é o preço da concorrência, só para comparar. "
  + "COMISSÃO e TAXA FIXA seguem a tabela da Shopee por faixa de preço — abaixo de R$80: 20% + R$4; a partir de R$80: 14% + R$16, R$20 (de R$100) ou R$26 (de R$200). Troque o preço e elas mudam de faixa sozinhas, em qualquer valor; vendedor CPF com mais de 450 pedidos já sai com os R$3 a mais. Não tem coluna de frete: na Shopee o frete grátis já sai da comissão. "
  + "Margem — verde: igual ou acima da desejada · amarelo: abaixo da desejada · vermelho: prejuízo. "
  + "\"Preço p/ margem desejada\" diz por quanto vender para bater a margem, já considerando em que faixa esse preço cai; ele fica vermelho quando passa do maior concorrente, e o preço de venda fica âmbar quando você passa do mercado.";

const PARAM_ROW = 2;
const HEADER_ROW = 3;
const FIRST_DATA_ROW = HEADER_ROW + 1;

// Linha de parametros: um valor por aba, logo acima da propria coluna. A linha de
// produto com o mesmo valor sai VAZIA e segue a linha 2 (ate 2026-09-17 era =$T$2, e
// o cliente abria a formula achando que a celula nao dava pra mudar); a que difere
// (produto de uma rodada com outra margem, por exemplo) sai com o numero proprio e
// nao segue - trocar o parametro nao pode apagar uma escolha feita produto a produto.
// As contas leem o valor que vale na linha pelas auxiliares ef* (EFETIVO).
// Desconto/cupom fica de fora: e decisao de cada produto, nao da aba.
const PARAM_KEYS = ["taxRate", "adsRate", "adsShare", "desiredMarginRate", "affiliateRate", "affiliateShare"] as const;
type ParamKey = (typeof PARAM_KEYS)[number];
const EFETIVO: Record<ParamKey, string> = {
  taxRate: "efTaxRate", adsRate: "efAdsRate", adsShare: "efAdsShare",
  desiredMarginRate: "efDesiredMarginRate", affiliateRate: "efAffiliateRate", affiliateShare: "efAffiliateShare"
};

function paramValues(rows: PricingSheetRow[]) {
  return Object.fromEntries(PARAM_KEYS.map((key) => {
    const contagem = new Map<number, number>();
    for (const row of rows) {
      const value = row[key];
      if (value != null) contagem.set(value, (contagem.get(value) ?? 0) + 1);
    }
    // Margem sem nenhum valor fica vazia (sem preco-alvo); o resto vale 0.
    const maisComum = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (key === "desiredMarginRate" ? null : 0);
    return [key, maisComum];
  })) as Record<ParamKey, number | null>;
}

function paramRefs(row: PricingSheetRow, params: Record<ParamKey, number | null>) {
  return Object.fromEntries(PARAM_KEYS.filter((key) => row[key] === params[key]).map((key) => [key, null]));
}

function efetivos(row: PricingSheetRow, line: number) {
  return Object.fromEntries(PARAM_KEYS.map((key) => {
    const celula = `$${COL[key]}${line}`;
    const parametro = `$${COL[key]}$${PARAM_ROW}`;
    const segue = key === "desiredMarginRate" ? `IF(ISNUMBER(${parametro}),${parametro},"")` : parametro;
    return [EFETIVO[key], { formula: `IF(${celula}="",${segue},${celula})`, result: row[key] ?? "" }];
  }));
}

function solid(argb: string) {
  return { type: "pattern", pattern: "solid", fgColor: { argb } } as const;
}

// Igual ao ROUND do Excel: 15 digitos significativos e meio centavo pra longe do
// zero. toFixed(2) arredondava 1,965 pra 1,96 (e 1,9649999... em binario), e o
// arquivo abria com um centavo diferente do que o Excel recalcula.
function round2(value: number) {
  return Math.sign(value) * Math.round(Number((Math.abs(value) * 100).toPrecision(15))) / 100;
}

// Aba sempre existe, mesmo sem nenhuma linha (marketplace sem PricingRun ainda) -
// so o banner + cabecalho, nunca omitida nem gera erro (ver spec).
export function addPricingSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  rows: PricingSheetRow[],
  bannerText = BANNER,
  hiddenColumns: string[] = []
) {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = COLUMNS.map((column) => ({ key: column.key, width: column.width }));
  // Esconde em vez de apagar: as formulas de todas as abas usam as mesmas letras.
  for (const key of [...hiddenColumns, ...COLUNAS_AUXILIARES]) sheet.getColumn(key).hidden = true;

  const banner = sheet.addRow([bannerText]);
  sheet.mergeCells(1, 1, 1, COLUMNS.length);
  banner.height = 96;
  banner.getCell(1).alignment = { vertical: "middle", wrapText: true };
  banner.getCell(1).font = { bold: true, size: 10, color: { argb: "FF1F3A5F" } };
  banner.getCell(1).fill = solid("FFEAF2FB");

  const params = paramValues(rows);
  const parametros = sheet.addRow({
    sku: "PARÂMETROS DA ABA → trocou aqui, todas as linhas mudam (linha digitada à mão fica com o valor dela)",
    ...params
  });
  sheet.mergeCells(PARAM_ROW, 1, PARAM_ROW, COLUMNS.findIndex((column) => column.key === "taxRate"));
  parametros.height = 24;
  parametros.getCell(1).font = { bold: true, color: { argb: "FF1F3A5F" } };
  parametros.getCell(1).alignment = { vertical: "middle" };
  parametros.getCell(1).fill = solid("FFEAF2FB");
  for (const key of PARAM_KEYS) {
    const cell = parametros.getCell(key);
    cell.numFmt = PERCENT;
    cell.fill = solid(HEADER_FILL.premissa);
    cell.font = { bold: true, color: { argb: HEADER_FONT.premissa } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = GRID_BORDER;
    cell.protection = { locked: false };
  }

  const header = sheet.addRow(
    COLUMNS.map((column) => `${HEADER_PREFIX[column.role] ?? ""}${column.header}`)
  );
  header.height = 30;
  COLUMNS.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.font = { bold: true, color: { argb: HEADER_FONT[column.role] } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.fill = solid(HEADER_FILL[column.role]);
    cell.border = GRID_BORDER;
  });

  for (const row of rows) {
    const line = FIRST_DATA_ROW + sheet.rowCount - HEADER_ROW;
    // Todas as contas em cache usam o preco da planilha (ver precoDaPlanilha), pra o
    // arquivo abrir com os mesmos numeros que o Excel recalcula.
    // Produto sem margem numa aba que tem margem segue a da aba (celula vazia).
    const comParametros = { ...row, desiredMarginRate: row.desiredMarginRate ?? params.desiredMarginRate };
    const linha = linhaNoPrecoDaPlanilha(comParametros);
    const added = sheet.addRow({
      ...linha, ...paramRefs(comParametros, params), ...efetivos(comParametros, line), ...stepColumns(linha, line),
      ...formulas(linha, line, comParametros.price)
    });
    COLUMNS.forEach((column, index) => {
      const cell = added.getCell(index + 1);
      if (column.numFmt) cell.numFmt = column.numFmt;
      const fill = BODY_FILL[column.role];
      if (fill) cell.fill = solid(fill);
      cell.border = GRID_BORDER;
      if (column.role === "edit") cell.font = { bold: true, size: 12 };
      if (column.role === "calc") cell.font = { italic: true, color: { argb: "FF3A3A42" } };
      // So o que e premissa/preco/mercado fica destravado - as colunas de formula
      // ficam trancadas pelo sheet.protect abaixo, e o Excel recusa a edicao.
      cell.protection = { locked: !EDITAVEL.includes(column.role) };
      if (column.key === "categoryLabel") {
        if (row.categoryNote) cell.note = row.categoryNote;
        if (!row.categoryConfirmed) {
          cell.fill = solid("FFF8D7DA");
          cell.font = { bold: true, color: { argb: "FF842029" } };
        }
      }
      if (column.key === "selectedScenario" && row.scenarioNote) cell.note = row.scenarioNote;
      if (column.key === "selectedScenario" && row.scenarios.length > 1) {
        cell.dataValidation = {
          type: "list",
          allowBlank: false,
          formulae: [`"${row.scenarios.map((scenario) => scenario.label).join(",")}"`]
        };
      }
    });
  }

  sheet.views = [{ state: "frozen", xSplit: 2, ySplit: HEADER_ROW }];
  sheet.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW, column: COLUMNS.length } };
  if (rows.length) addHighlights(sheet, FIRST_DATA_ROW + rows.length - 1);
  // Sem senha de proposito: o objetivo e evitar o acidente de apagar uma formula,
  // nao trancar o cliente fora da planilha - quem quiser mexer tira a protecao em
  // dois cliques, sem precisar pedir nada pra ninguem.
  void sheet.protect("", {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatCells: true,
    formatColumns: true,
    formatRows: true,
    autoFilter: true,
    sort: true
  });
  return sheet;
}

// Comissao, taxa fixa e frete viram uma cadeia de IF quando o produto cruzou um
// degrau do ML durante a cotacao - assim o frete acompanha o preco em vez de
// ficar congelado num lado do degrau. Sem degrau (o caso da maioria), continuam
// numeros e a linha sai identica a de antes.
function stepColumns(row: PricingSheetRow, line: number) {
  const temCenarios = row.scenarios.length > 1;
  if (row.segments.length < 2 && !temCenarios) return {};
  // Tolerancia pra considerar faixas "iguais": meio centavo em R$, mas comissao so
  // se for exatamente a mesma - o preco-alvo usa a comissao exata de cada faixa, e
  // qualquer arredondamento na celula (1 ponto fechava a margem abaixo; 0,01 ponto
  // ainda deixava o preco centavos acima em produto caro) descasa os dois.
  return {
    commissionRate: stepCell(row, line, (segment) => segment.commissionRate, 1e-12),
    fixedFee: stepCell(row, line, (segment) => segment.fixedFee, 0.005),
    shipping: stepCell(row, line, (segment) => segment.shipping, 0.005)
  };
}

// Duas dimensoes empilhadas: por fora, o cenario escolhido na lista suspensa;
// por dentro, a faixa de preco daquele cenario. Cada uma so aparece se de fato
// variar - produto de um cenario so e sem degrau continua sendo um numero.
function stepCell(
  row: PricingSheetRow,
  line: number,
  valueOf: (segment: PriceSegment) => number,
  tolerancia: number
) {
  const atQuoted = valueOf(segmentAt(row.segments, row.price ?? 0, row));
  if (row.scenarios.length > 1) {
    const porCenario = row.scenarios.map((scenario) => ({
      label: scenario.label,
      expressao: faixaFormula(
        scenario.segments.length ? scenario.segments : [{ threshold: 0, ...scenario }],
        line,
        valueOf,
        tolerancia
      )
    }));
    if (porCenario.every((item) => item.expressao === porCenario[0].expressao)) {
      return numeroOuFormula(porCenario[0].expressao, atQuoted);
    }
    const formula = porCenario.slice(0, -1).reduceRight(
      (fallback, item) => `IF($${COL.selectedScenario}${line}="${item.label}",${item.expressao},${fallback})`,
      porCenario[porCenario.length - 1].expressao
    );
    return { formula, result: atQuoted };
  }
  return numeroOuFormula(faixaFormula(row.segments, line, valueOf, tolerancia), atQuoted);
}

function numeroOuFormula(expressao: string, result: number) {
  return /^[\d.]+$/.test(expressao) ? result : { formula: expressao, result };
}

// Da faixa mais alta pra mais baixa: o ultimo else e a faixa de baixo.
function faixaFormula(
  segments: PriceSegment[],
  line: number,
  valueOf: (segment: PriceSegment) => number,
  tolerancia: number
) {
  const values = segments.map(valueOf);
  if (!values.length) return "0";
  if (values.every((value) => Math.abs(value - values[0]) < tolerancia)) return String(values[0]);
  // Percorre de baixo pra cima: cada faixa embrulha as de baixo, entao a mais
  // alta termina por fora. Com .reverse() a de baixo ficava por fora e, a partir
  // de 3 faixas, R$100 caia em ">=8" (so 2 faixas escondiam o erro).
  return segments.slice(1).reduce(
    (fallback, segment) => `IF($${COL.price}${line}>=${segment.threshold},${valueOf(segment)},${fallback})`,
    String(values[0])
  );
}

function segmentAt(segments: PriceSegment[], price: number, row: PricingSheetRow) {
  const found = [...segments].reverse().find((segment) => price >= segment.threshold);
  return found ?? {
    threshold: 0,
    commissionRate: row.commissionRate ?? 0,
    fixedFee: row.fixedFee,
    shipping: row.shipping
  };
}

// Mesma conta da tela, so que em formula: taxas sobre o preco + fixas, frete por
// fora, lucro contra custo + embalagem. Custo vazio? A formula continua valendo -
// o cliente digita o custo e a margem aparece.
function formulas(row: PricingSheetRow, line: number, precoCotado: number | null) {
  if (row.price == null || row.commissionRate == null) return {};
  const c = (key: string) => `$${COL[key]}${line}`;
  const e = (key: ParamKey) => c(EFETIVO[key]);
  const price = row.price;
  const ads = round2(price * row.adsRate);
  // Afiliado so cobra nos pedidos que vieram dele, sobre o valor sem cupom: o preco
  // reserva a media (comissao x % do faturamento via afiliado), como o TACOS faz com ads.
  const baseAfiliado = price * (1 - row.discountRate);
  const reservaAfiliado = round2(baseAfiliado * row.affiliateRate * row.affiliateShare);
  const reservaAfiliadoFormula = `ROUND(${c("price")}*(1-${c("discountRate")})*${e("affiliateRate")}*${e("affiliateShare")},2)`;
  const fees = round2(
    round2(price * row.commissionRate) + row.fixedFee
      + round2(price * row.taxRate) + round2(price * row.extraRate) + row.extraFixedFee
      + round2(price * row.discountRate) + ads + reservaAfiliado
  );
  const receives = round2(price - fees - row.shipping);
  const profit = round2(receives - (row.cost ?? 0) - row.packagingCost);
  const desejada = row.desiredMarginRate ?? 0;
  // Lucro de uma venda que NAO pagou o TACOS: e dele que sai o anuncio quando a
  // venda veio da campanha (ACOS = 1/ROAS).
  const semAds = profit + ads;
  const antesDoAds = `(${c("profit")}+ROUND(${c("price")}*${e("adsRate")},2))`;
  const cotado = precoCotado ?? price;
  const alvo = c("targetPrice");
  return {
    // Preco aprovado e numero: nao segue a margem desejada, senao o editado some.
    price: row.priceLocked ? price : {
      // Centavo pra cima sem ROUNDUP(x,2) direto: 131,58 vira 13158,000000000002 em
      // ponto flutuante e subia pra 131,59. Arredondar os centavos antes resolve em
      // qualquer programa (Excel, Google Sheets).
      formula: `IF(${alvo}="",${cotado},IF(ABS(${alvo}-${cotado})<${TOLERANCIA_PRECO},${cotado},ROUNDUP(ROUND(${alvo}*100,4),0)/100))`,
      result: price
    },
    fees: {
      formula: `ROUND(${c("price")}*${c("commissionRate")},2)+${c("fixedFee")}+ROUND(${c("price")}*${e("taxRate")},2)+ROUND(${c("price")}*${c("extraRate")},2)+${c("extraFixedFee")}+ROUND(${c("price")}*${c("discountRate")},2)+ROUND(${c("price")}*${e("adsRate")},2)+${reservaAfiliadoFormula}`,
      result: fees
    },
    receives: { formula: `${c("price")}-${c("fees")}-${c("shipping")}`, result: receives },
    profit: { formula: `${c("receives")}-${c("cost")}-${c("packagingCost")}`, result: profit },
    marginPercent: {
      formula: `IF(${c("price")}>0,${c("profit")}/${c("price")},"")`,
      result: price > 0 ? profit / price : 0
    },
    // Formula reversa: custos em R$ dividido por 1 menos todos os percentuais.
    // Responde "por quanto eu preciso vender", sem iterar. Fica em branco quando
    // os percentuais somam 100% ou mais (nenhum preco fecha essa conta) - e o
    // alvo tambem quando nao ha margem desejada.
    // A conta pesada fica nas auxiliares (999999999 = nenhum preco fecha); aqui so
    // troca "sem solucao" por vazio. ISNUMBER e nao "margem>0": margem 0% e pedido
    // valido (preco de lucro zero), so a celula vazia fica sem alvo.
    minimumPrice: {
      formula: `IF(${c("minimumRaw")}<${NO_SOLUTION},${c("minimumRaw")},"")`,
      result: arredondado(targetPrice(row, 0))
    },
    targetPrice: {
      formula: `IF(AND(ISNUMBER(${e("desiredMarginRate")}),${c("targetRaw")}<${NO_SOLUTION}),${c("targetRaw")},"")`,
      result: arredondado(row.desiredMarginRate != null ? targetPrice(row, row.desiredMarginRate) : null)
    },
    targetRaw: {
      formula: targetPriceFormula(row, line, e("desiredMarginRate")),
      result: targetPrice(row, desejada) ?? Number(NO_SOLUTION)
    },
    minimumRaw: { formula: targetPriceFormula(row, line, null), result: targetPrice(row, 0) ?? Number(NO_SOLUTION) },
    rateSum: {
      formula: `${e("taxRate")}+${c("extraRate")}+${c("discountRate")}+${e("adsRate")}+(1-${c("discountRate")})*${e("affiliateRate")}*${e("affiliateShare")}`,
      result: row.taxRate + row.extraRate + row.discountRate + row.adsRate + taxaReservaAfiliado(row)
    },
    fixedSum: {
      formula: `${c("cost")}+${c("packagingCost")}+${c("extraFixedFee")}`,
      result: (row.cost ?? 0) + row.packagingCost + row.extraFixedFee
    },
    // Folga menor que 1% do preco e ROAS acima de 100x: nenhuma campanha chega la,
    // e o numero gigante (preco exato na margem dividia por quase zero) so confunde.
    roasMin: {
      formula: `IF(${antesDoAds}>${c("price")}*${FOLGA_MINIMA},${c("price")}/${antesDoAds},"${SEM_LUCRO}")`,
      result: semAds > price * FOLGA_MINIMA ? price / semAds : SEM_LUCRO
    },
    // ROAS da campanha = faturamento via anuncio / gasto = (% via anuncio x total) /
    // (TACOS x total). Pedir 1/TACOS (a coluna antiga) exigia 100% das vendas via
    // anuncio - ACOS nunca fica abaixo do TACOS - e travava a entrega da campanha.
    roasGoal: {
      formula: `IF(AND(${e("adsRate")}>0,${e("adsShare")}>0),${e("adsShare")}/${e("adsRate")},"${FALTA_DADO}")`,
      result: row.adsRate > 0 && row.adsShare > 0 ? row.adsShare / row.adsRate : FALTA_DADO
    },
    // Venda que veio do afiliado: devolve a reserva media e paga a comissao cheia.
    affiliateMargin: {
      formula: `IF(${c("price")}>0,(${c("profit")}+${reservaAfiliadoFormula}-ROUND(${c("price")}*(1-${c("discountRate")})*${e("affiliateRate")},2))/${c("price")},"")`,
      result: price > 0 ? (profit + reservaAfiliado - round2(baseAfiliado * row.affiliateRate)) / price : ""
    }
  };
}

const taxaReservaAfiliado = (row: PricingSheetRow) => (1 - row.discountRate) * row.affiliateRate * row.affiliateShare;

const FOLGA_MINIMA = 0.01;
const SEM_LUCRO = "sem lucro";
const FALTA_DADO = "preencha TACOS e %";

function arredondado(value: number | null) {
  return value == null ? "" : round2(value);
}

// Preco de venda segue a margem desejada. Enquanto o alvo fica a menos de 2
// centavos do preco cotado (o motor arredonda diferente), vale o da tela, centavo
// a centavo; mexeu na margem, no TACOS ou num custo, vira o alvo arredondado pra
// cima. Sem alvo (sem margem desejada, ou nenhum preco fecha), fica o cotado. O
// alvo nunca depende do preco, entao a formula nao vira referencia circular.
const TOLERANCIA_PRECO = 0.02;

// Se o preco da planilha caiu noutra faixa (Shopee de R$5 pra R$11,12, por
// exemplo), comissao, taxa fixa e frete em cache tem que ser os da faixa nova - a
// formula ja troca ao recalcular, mas pre-visualizacao (Numbers, Quick Look, anexo
// de e-mail) mostra o cache, e mostrava margem de 6% no lugar de 20%.
function linhaNoPrecoDaPlanilha(row: PricingSheetRow): PricingSheetRow {
  if (row.priceLocked) return row;
  const price = precoDaPlanilha(row);
  if (price == null || price === row.price) return row;
  const faixa = segmentAt(row.segments, price, row);
  return { ...row, price, commissionRate: faixa.commissionRate, fixedFee: faixa.fixedFee, shipping: faixa.shipping };
}

function precoDaPlanilha(row: PricingSheetRow) {
  if (row.price == null || row.desiredMarginRate == null || row.commissionRate == null) return row.price;
  const alvo = targetPrice(row, row.desiredMarginRate);
  if (alvo == null || Math.abs(alvo - row.price) < TOLERANCIA_PRECO) return row.price;
  return Math.ceil(Number((alvo * 100).toFixed(4))) / 100;
}

// Sem degrau: a conta e direta e usa as celulas, entao mexer numa premissa
// (comissao, imposto) muda o alvo junto.
const NO_SOLUTION = "999999999";

// margem null = preco minimo (lucro zero).
function targetPriceFormula(row: PricingSheetRow, line: number, margem: string | null): string {
  // Com lista suspensa, cada cenario tem o seu alvo: o preco que fecha a margem
  // no Classico nao e o mesmo do Premium (frete e comissao diferentes). So vale
  // a forma compacta quando NENHUM cenario tem degrau - ai as celulas de
  // comissao/frete ja seguem o cenario e o alvo vai junto de graca.
  if (row.scenarios.length > 1 && row.scenarios.some((scenario) => scenario.segments.length > 1)) {
    return row.scenarios.slice(0, -1).reduceRight(
      (fallback, scenario) =>
        `IF($${COL.selectedScenario}${line}="${scenario.label}",${alvoDoCenario(scenario, line, margem)},${fallback})`,
      alvoDoCenario(row.scenarios[row.scenarios.length - 1], line, margem)
    );
  }
  if (row.segments.length < 2) {
    const denominator = denominador(`$${COL.commissionRate}${line}`, line, margem);
    return `IF(${denominator}>0,${numerador(`$${COL.fixedFee}${line}`, `$${COL.shipping}${line}`, line)}/(${denominator}),${NO_SOLUTION})`;
  }
  return alvoPorFaixas(row.segments, line, margem, true);
}

// Percentuais que saem do preco (somados na auxiliar) e, no preco-alvo, a margem
// desejada. No preco minimo a margem some da conta.
function denominador(comissao: string, line: number, margem: string | null) {
  return `1-${comissao}-$${COL.rateSum}${line}${margem ? `-${margem}` : ""}`;
}

// Custo + embalagem + extra fixo (somados na auxiliar), taxa fixa e frete.
function numerador(taxaFixa: string | number, frete: string | number, line: number) {
  return `($${COL.fixedSum}${line}+${taxaFixa}+${frete})`;
}

function alvoPorFaixas(
  segments: PriceSegment[],
  line: number,
  margem: string | null,
  // Com lista de cenarios a celula de frete pode ter IF pelo preco, e o preco
  // depende do alvo: apontar pra ela seria referencia circular.
  freteDaCelula: boolean
) {
  // Com degrau, cada faixa tem o SEU preco-alvo, e ele so vale se cair dentro da
  // propria faixa - senao aquela faixa nao tem solucao. Onde nao tem, a resposta
  // e o inicio da faixa de cima. Por isso as taxas entram como constante da
  // faixa, nao como referencia de celula (a celula vale no preco atual, nao no
  // preco-alvo). Ver spec de frete-por-faixa.
  // Taxa arredondada so aqui, pra formula nao virar um numero de 17 digitos - o
  // erro fica na quarta casa do centavo. A coluna D continua na precisao cheia,
  // que e a que precisa reproduzir a tela.
  const taxa = (segment: PriceSegment) => segment.commissionRate.toFixed(6);
  // Frete igual em todas as faixas (Shopee sempre): aponta pra celula, pra quem
  // editar o frete ver o alvo mudar junto.
  const freteUnico = segments.every((segment) => toCents(segment.shipping) === toCents(segments[0].shipping));
  const frete = (segment: PriceSegment) => freteUnico && freteDaCelula ? `$${COL.shipping}${line}` : segment.shipping;
  const candidates = segments.map((segment, index) => {
    const denominator = denominador(taxa(segment), line, margem);
    // Denominador entre parenteses: sem eles o Excel lia "/1-taxa-..." como
    // dividir por 1 e subtrair, e o alvo recalculado saia errado (o valor em
    // cache, feito em JS, escondia o erro ate alguem mexer na linha).
    const alvo = `${numerador(segment.fixedFee, frete(segment), line)}/(${denominator})`;
    const proxima = segments[index + 1];
    const dentroDaFaixa = proxima
      ? `IF(${alvo}<${proxima.threshold},MAX(${alvo},${segment.threshold}),${NO_SOLUTION})`
      : `MAX(${alvo},${segment.threshold})`;
    return `IF(${denominator}>0,${dentroDaFaixa},${NO_SOLUTION})`;
  });
  // Nenhuma faixa com solucao da 999999999 - a coluna visivel troca por vazio.
  return `MIN(${candidates.join(",")})`;
}

function alvoDoCenario(
  scenario: SheetScenario,
  line: number,
  margem: string | null
) {
  const segments = scenario.segments.length ? scenario.segments : [{ threshold: 0, ...scenario }];
  return alvoPorFaixas(segments, line, margem, false);
}

// margem 0 = preco minimo (lucro zero).
function targetPrice(row: PricingSheetRow, margem: number) {
  if (row.commissionRate == null) return null;
  // O valor cacheado e o do cenario que a rodada escolheu - e o que o cliente ve
  // antes de mexer na lista suspensa.
  const escolhido = row.scenarios.find((scenario) => scenario.label === row.selectedScenario);
  const premissas = escolhido ?? {
    commissionRate: row.commissionRate,
    fixedFee: row.fixedFee,
    shipping: row.shipping,
    segments: row.segments
  };
  const custos = (row.cost ?? 0) + row.packagingCost + row.extraFixedFee;
  const alvoDe = (segment: { commissionRate: number; fixedFee: number; shipping: number }) => {
    const denominator = 1 - segment.commissionRate - row.taxRate - row.extraRate - row.discountRate - row.adsRate - taxaReservaAfiliado(row) - margem;
    return denominator > 0 ? (custos + segment.fixedFee + segment.shipping) / denominator : null;
  };
  if (premissas.segments.length < 2) {
    return alvoDe(premissas);
  }
  const candidatos = premissas.segments.map((segment, index) => {
    const alvo = alvoDe(segment);
    if (alvo == null) return Infinity;
    const proxima = premissas.segments[index + 1];
    return proxima ? (alvo < proxima.threshold ? Math.max(alvo, segment.threshold) : Infinity)
      : Math.max(alvo, segment.threshold);
  });
  const menor = Math.min(...candidatos);
  return Number.isFinite(menor) ? menor : null;
}

// Semaforo da margem + destaque no preco quando o produto da prejuizo: o cliente
// bate o olho e sabe qual linha (e qual celula) ele precisa mexer.
function addHighlights(sheet: ExcelJS.Worksheet, lastRow: number) {
  const first = FIRST_DATA_ROW;
  sheet.addConditionalFormatting({
    ref: `${COL.marginPercent}${first}:${COL.marginPercent}${lastRow}`,
    rules: [
      {
        type: "expression", priority: 1, formulae: [`AND($${COL.price}${first}>0,$${COL.profit}${first}<0)`],
        style: { fill: solid("FFF8D7DA"), font: { bold: true, color: { argb: "FF842029" } } }
      },
      {
        type: "expression", priority: 2, formulae: [`AND($${COL.price}${first}>0,N($${COL.efDesiredMarginRate}${first})>0,$${COL.marginPercent}${first}<$${COL.efDesiredMarginRate}${first})`],
        style: { fill: solid("FFFFF3CD"), font: { bold: true, color: { argb: "FF8A6100" } } }
      },
      {
        type: "expression", priority: 3, formulae: [`AND($${COL.price}${first}>0,$${COL.profit}${first}>=0)`],
        style: { fill: solid("FFD1E7DD"), font: { bold: true, color: { argb: "FF0F5132" } } }
      }
    ]
  });
  // Preco acima do maior concorrente: a margem pode ter melhorado, mas o anuncio
  // saiu do mercado - o outro lado da mesma decisao.
  sheet.addConditionalFormatting({
    ref: `${COL.price}${first}:${COL.price}${lastRow}`,
    rules: [
      {
        type: "expression", priority: 5, formulae: [`AND($${COL.competitorMax}${first}>0,$${COL.price}${first}>$${COL.competitorMax}${first})`],
        style: { fill: solid("FFFFE8CC") }
      }
    ]
  });
  // ROAS objetivo abaixo do minimo (ou sem lucro antes do anuncio): a media da loja
  // fecha, mas cada venda que vem do anuncio da prejuizo.
  sheet.addConditionalFormatting({
    ref: `${COL.roasGoal}${first}:${COL.roasGoal}${lastRow}`,
    rules: [
      {
        type: "expression", priority: 7,
        formulae: [`AND(ISNUMBER($${COL.roasGoal}${first}),OR(NOT(ISNUMBER($${COL.roasMin}${first})),$${COL.roasGoal}${first}<$${COL.roasMin}${first}))`],
        style: { fill: solid("FFF8D7DA"), font: { bold: true, color: { argb: "FF842029" } } }
      }
    ]
  });
  // Nem sempre a margem desejada cabe neste mercado: se o proprio preco-alvo ja
  // passa do maior concorrente, o problema nao e o preco, e a margem pedida.
  sheet.addConditionalFormatting({
    ref: `${COL.targetPrice}${first}:${COL.targetPrice}${lastRow}`,
    rules: [
      {
        type: "expression", priority: 6, formulae: [`AND($${COL.competitorMax}${first}>0,$${COL.targetPrice}${first}>$${COL.competitorMax}${first})`],
        style: { font: { bold: true, color: { argb: "FF842029" } } }
      }
    ]
  });
  sheet.addConditionalFormatting({
    ref: `${COL.price}${first}:${COL.price}${lastRow}`,
    rules: [
      {
        type: "expression", priority: 4, formulae: [`AND($${COL.price}${first}>0,$${COL.profit}${first}<0)`],
        style: {
          font: { bold: true, color: { argb: "FF842029" } },
          border: {
            top: { style: "medium", color: { argb: "FFDC3545" } },
            left: { style: "medium", color: { argb: "FFDC3545" } },
            bottom: { style: "medium", color: { argb: "FFDC3545" } },
            right: { style: "medium", color: { argb: "FFDC3545" } }
          }
        }
      }
    ]
  });
}

// Aba de instrucoes: o aviso do topo de cada aba ficou longo demais pra ler de
// uma vez. Aqui vai o mesmo conteudo em ordem de preenchimento, um item por linha.
const COMO_PREENCHER: (string | [string, string])[] = [
  "Como preencher a planilha de precificação",
  ["", "Cada aba (Mercado Livre, Shopee, TikTok Shop) funciona do mesmo jeito: mudou uma célula, a conta refaz sozinha."],
  "Cores",
  ["✏ Amarelo", "Preço de venda e Cenário — as decisões principais."],
  ["✏ Azul", "Premissas: custos e percentuais que entram na conta. Pode editar."],
  ["🔒 Cinza", "Resultado calculado. Fica travado para ninguém apagar a fórmula sem querer (Revisão → Desproteger Planilha, sem senha, se precisar mesmo)."],
  ["Roxo", "Preço dos concorrentes, só para comparar."],
  "Passo 1 — Linha 2 (parâmetros da aba)",
  ["Como funciona", "A linha logo abaixo do aviso tem um valor para a aba inteira. Trocou ali, todos os produtos seguem. Nas linhas dos produtos essas células ficam vazias enquanto seguem a linha 2."],
  ["Mudar só um produto", "Nas linhas dos produtos essas células vêm VAZIAS: vazio = segue a linha 2. Para trocar só aquele produto, digite o valor na célula dele (ex.: 20%). Para voltar a seguir a linha 2, apague o que digitou."],
  ["Impostos", "Alíquota sobre a venda. Confirme com o contador a do seu regime (Simples, Presumido etc.)."],
  ["Anúncio (% do preço)", "Quanto do preço de venda de cada produto você separa para anúncio. Ex.: 10% num produto de R$ 80 = R$ 8 por venda; no mês, é o teto de gasto com anúncio (10% do faturamento). Loja sem vendas: é uma decisão sua. Já vende: gasto com anúncios ÷ faturamento total de um mês fechado."],
  ["Margem desejada", "Quanto você quer ganhar sobre o preço. O preço de venda se ajusta para bater nela. Pode ser uma para a aba toda (linha 2) e outra em produtos específicos (digite na linha do produto)."],
  ["Comissão afiliado % (Shopee)", "Comissão extra que você oferece ao afiliado. Sem afiliado, deixe 0."],
  ["% faturamento via afiliado (Shopee)", "Quanto do faturamento vem dos links de afiliado, de um mês fechado. Sem histórico, deixe 0 ou um chute baixo (ex.: 10%)."],
  "Passo 2 — Conferir o que já vem preenchido",
  ["Categoria (ML)", "Define a comissão. EM VERMELHO = ninguém confirmou a categoria; confira na tela do produto antes de decidir o preço."],
  ["Custo", "Vem do cadastro. Confira se é o custo real de compra do produto."],
  ["Comissão, Taxa fixa, Frete", "Cotados no marketplace e mudam sozinhos com a faixa de preço. Evite digitar por cima: a célula perde a fórmula e deixa de acompanhar o preço."],
  "Passo 3 — Ajustar produto a produto",
  ["Cenário (ML)", "Lista suspensa: Clássico ou Premium, frete grátis ou pago pelo comprador. Clássico = comissão menor, sem parcelamento sem juros. Premium = comissão maior, com parcelamento sem juros e mais exposição. Trocou, comissão, frete, preço e margem passam a ser os daquele tipo."],
  ["Embalagem (R$)", "Caixa, fita, etiqueta, plástico por unidade. Sai direto do lucro — vale preencher."],
  ["Desconto/cupom %", "Só nos produtos em que você dá cupom ou promoção. É por produto, não tem na linha 2."],
  ["Extras % / Extra fixo (R$)", "Qualquer outro custo que não tem coluna própria: em % do preço (ex.: taxa de antecipação) ou em R$ por venda (ex.: brinde)."],
  ["Preço de venda", "Já vem no preço que bate a margem desejada. Digitou outro preço? A linha fica com o seu preço e a margem vira o resultado."],
  ["Concorrente mín./médio/máx.", "Opcional. Preencha se souber os preços do mercado, para comparar."],
  "Passo 4 — Ler o resultado",
  ["Total de taxas / Recebe / Lucro", "A conta da venda: preço − taxas − frete = recebe; recebe − custo − embalagem = lucro."],
  ["Margem", "Verde: igual ou acima da desejada. Amarelo: abaixo da desejada. Vermelho: prejuízo."],
  ["Preço mínimo (lucro zero)", "Abaixo dele, prejuízo."],
  ["Preço p/ margem desejada", "Por quanto vender para bater a margem. Fica vermelho quando passa do maior concorrente."],
  ["ROAS mínimo", "Meta de ROAS para pôr na campanha (Mercado Ads / Shopee Ads). Abaixo dele, a venda que veio do anúncio dá prejuízo."],
  ["Margem via afiliado (Shopee)", "Quanto sobra numa venda que veio de afiliado, pagando a comissão cheia."],
  "Diferenças entre as abas",
  ["Shopee", "Sem Categoria, Cenário e Frete: o frete grátis já sai da comissão, e comissão e taxa fixa seguem a tabela da Shopee por faixa de preço, sozinhas."],
  ["TikTok Shop", "Sem colunas de anúncio e afiliado."],
  "Roteiro rápido",
  ["1", "Linha 2: impostos, margem desejada e anúncio (% do preço)."],
  ["2", "Embalagem de cada produto."],
  ["3", "Cenário (ML): Clássico ou Premium."],
  ["4", "Desconto só onde tiver cupom/promoção; margem diferente só nos produtos que precisarem."],
  ["5", "Conferir o preço de venda e ajustar à mão onde quiser."],
  ["6", "Na campanha de anúncio, usar o ROAS mínimo como meta."]
];

export function addGuideSheet(workbook: ExcelJS.Workbook, name = "Como preencher") {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = [{ width: 34 }, { width: 110 }];
  for (const item of COMO_PREENCHER) {
    if (typeof item === "string") {
      const titulo = sheet.rowCount === 0;
      const row = sheet.addRow([item]);
      sheet.mergeCells(row.number, 1, row.number, 2);
      row.height = titulo ? 30 : 22;
      row.getCell(1).font = { bold: true, size: titulo ? 16 : 12, color: { argb: titulo ? "FF1F3A5F" : "FFFFFFFF" } };
      row.getCell(1).alignment = { vertical: "middle" };
      if (!titulo) row.getCell(1).fill = solid(HEADER_FILL.premissa);
      continue;
    }
    const row = sheet.addRow(item);
    row.getCell(1).font = { bold: true };
    row.getCell(1).alignment = { vertical: "top", wrapText: true };
    row.getCell(2).alignment = { vertical: "top", wrapText: true };
    // Excel nao ajusta altura de celula com quebra de linha sozinho ao gerar o arquivo.
    row.height = 15 * Math.max(1, Math.ceil(item[1].length / 100));
  }
  return sheet;
}
