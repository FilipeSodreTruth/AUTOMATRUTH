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
};

type QuotePathPoint = {
  price: number;
  saleFeeAmount: number;
  fixedFeeAmount: number;
  shippingCostAmount: number;
};

function toRow(source: SheetSource): PricingSheetRow {
  const price = source.suggestedPrice;
  const fixedFee = source.fixedFeeAmount || 0;
  return {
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
  & { desiredMarginPercent?: number | null; pricingRun?: { sellerType: string | null } | null };
type TikTokSheetInput = Omit<TikTokPricingTableResult, "productReview" | "id" | "productReviewId">
  & { desiredMarginPercent?: number | null };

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

type Role = "id" | "premissa" | "edit" | "calc" | "mercado" | "categoria";

const COLUMNS: { header: string; key: string; width: number; numFmt?: string; role: Role }[] = [
  { header: "SKU", key: "sku", width: 16, role: "id" },
  { header: "Nome", key: "name", width: 38, role: "id" },
  { header: "Categoria", key: "categoryLabel", width: 26, role: "categoria" },
  { header: "Cenário", key: "selectedScenario", width: 26, role: "edit" },
  { header: "Custo", key: "cost", width: 12, numFmt: MONEY, role: "premissa" },
  { header: "Comissão", key: "commissionRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Taxa fixa", key: "fixedFee", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Frete", key: "shipping", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Impostos", key: "taxRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Extras %", key: "extraRate", width: 11, numFmt: PERCENT, role: "premissa" },
  { header: "Extra fixo", key: "extraFixedFee", width: 11, numFmt: MONEY, role: "premissa" },
  { header: "Preço de venda", key: "price", width: 16, numFmt: MONEY, role: "edit" },
  { header: "Total de taxas", key: "fees", width: 14, numFmt: MONEY, role: "calc" },
  { header: "Recebe", key: "receives", width: 13, numFmt: MONEY, role: "calc" },
  { header: "Lucro", key: "profit", width: 13, numFmt: MONEY, role: "calc" },
  { header: "Margem", key: "marginPercent", width: 11, numFmt: PERCENT, role: "calc" },
  { header: "Margem desejada", key: "desiredMarginRate", width: 16, numFmt: PERCENT, role: "premissa" },
  { header: "Preço p/ margem desejada", key: "targetPrice", width: 20, numFmt: MONEY, role: "calc" },
  { header: "Concorrente mín.", key: "competitorMin", width: 15, numFmt: MONEY, role: "mercado" },
  { header: "Concorrente médio", key: "competitorAverage", width: 16, numFmt: MONEY, role: "mercado" },
  { header: "Concorrente máx.", key: "competitorMax", width: 15, numFmt: MONEY, role: "mercado" }
];

// Cabecalho com cor cheia e texto branco, corpo com tom nitido: o cliente tem que
// bater o olho e saber onde pode mexer, sem precisar ler o aviso. O prefixo no
// texto do cabecalho ("Edite:" / "Nao edite:") diz a mesma coisa sem depender de
// enxergar cor - e as colunas de formula ainda sao TRAVADAS de verdade
// (sheet.protect), entao mexer nelas o Excel recusa.
// Letra de cada coluna derivada da ordem de COLUMNS - as formulas referenciam
// COL.price em vez de "$J", entao inserir uma coluna no meio nao quebra nada.
const COL = Object.fromEntries(
  COLUMNS.map((column, index) => [column.key, String.fromCharCode(65 + index)])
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

const BANNER = "✏ AMARELO e AZUL você edita — o amarelo (Preço de venda) é o principal, e os azuis são as premissas: custo, comissão, taxa fixa, frete, impostos, extras e margem desejada. Mudou qualquer uma, a conta refaz sozinha. "
  + "🔒 CINZA é fórmula e está TRAVADO (total de taxas, recebe, lucro, margem, preço p/ margem desejada): o Excel não deixa digitar por cima, para ninguém apagar o cálculo sem querer. Precisa mesmo? Revisão → Desproteger Planilha, sem senha. "
  + "ROXO é o preço da concorrência, só para comparar. "
  + "CATEGORIA EM VERMELHO significa que ninguém confirmou a categoria daquele produto: o Mercado Livre só adivinhou pelo nome, e é a categoria que define a comissão. Confirme na tela do produto antes de decidir o preço dessas linhas. "
  + "A coluna CENÁRIO tem uma lista: troque entre Clássico e Premium, frete grátis ou pago pelo comprador, e comissão, frete, margem e preço-alvo passam a ser os daquele tipo de anúncio — tudo já cotado no Mercado Livre, sem precisar gerar de novo. Só aparecem os cenários que o ML aceita para aquele produto. "
  + "Margem — verde: igual ou acima da desejada · amarelo: abaixo da desejada · vermelho: prejuízo. "
  + "\"Preço p/ margem desejada\" diz por quanto vender para bater a margem; ele fica vermelho quando passa do maior concorrente, e o preço de venda fica âmbar quando você passa do mercado. "
  + "Frete e taxa fixa acompanham a faixa de preço dentro do intervalo que foi cotado; fora dele valem os da ponta mais próxima — em mudança grande de preço, refaça a cotação na tela.";

// Na Shopee nao existe cenario (um tipo de anuncio so), a comissao nao depende de
// categoria e o frete gratis ja sai da comissao - colunas que so confundiam.
export const SHOPEE_HIDDEN_COLUMNS = ["categoryLabel", "selectedScenario", "shipping"];

export const SHOPEE_BANNER = "✏ AMARELO e AZUL você edita — o amarelo (Preço de venda) é o principal, e os azuis são as premissas: custo, impostos, extras e margem desejada. Mudou qualquer uma, a conta refaz sozinha. "
  + "🔒 CINZA é fórmula e está TRAVADO (total de taxas, recebe, lucro, margem, preço p/ margem desejada): o Excel não deixa digitar por cima, para ninguém apagar o cálculo sem querer. Precisa mesmo? Revisão → Desproteger Planilha, sem senha. "
  + "ROXO é o preço da concorrência, só para comparar. "
  + "COMISSÃO e TAXA FIXA seguem a tabela da Shopee por faixa de preço — abaixo de R$80: 20% + R$4; a partir de R$80: 14% + R$16, R$20 (de R$100) ou R$26 (de R$200). Troque o preço e elas mudam de faixa sozinhas, em qualquer valor; vendedor CPF com mais de 450 pedidos já sai com os R$3 a mais. Não tem coluna de frete: na Shopee o frete grátis já sai da comissão. "
  + "Margem — verde: igual ou acima da desejada · amarelo: abaixo da desejada · vermelho: prejuízo. "
  + "\"Preço p/ margem desejada\" diz por quanto vender para bater a margem, já considerando em que faixa esse preço cai; ele fica vermelho quando passa do maior concorrente, e o preço de venda fica âmbar quando você passa do mercado.";

const HEADER_ROW = 2;
const FIRST_DATA_ROW = HEADER_ROW + 1;

function solid(argb: string) {
  return { type: "pattern", pattern: "solid", fgColor: { argb } } as const;
}

function round2(value: number) {
  return Number(value.toFixed(2));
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
  for (const key of hiddenColumns) sheet.getColumn(key).hidden = true;

  const banner = sheet.addRow([bannerText]);
  sheet.mergeCells(1, 1, 1, COLUMNS.length);
  banner.height = 62;
  banner.getCell(1).alignment = { vertical: "middle", wrapText: true };
  banner.getCell(1).font = { bold: true, size: 10, color: { argb: "FF1F3A5F" } };
  banner.getCell(1).fill = solid("FFEAF2FB");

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
    const added = sheet.addRow({ ...row, ...stepColumns(row, line), ...formulas(row, line) });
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
  return {
    commissionRate: stepCell(row, line, (segment) => segment.commissionRate),
    fixedFee: stepCell(row, line, (segment) => segment.fixedFee),
    shipping: stepCell(row, line, (segment) => segment.shipping)
  };
}

// Duas dimensoes empilhadas: por fora, o cenario escolhido na lista suspensa;
// por dentro, a faixa de preco daquele cenario. Cada uma so aparece se de fato
// variar - produto de um cenario so e sem degrau continua sendo um numero.
function stepCell(
  row: PricingSheetRow,
  line: number,
  valueOf: (segment: PriceSegment) => number
) {
  const atQuoted = valueOf(segmentAt(row.segments, row.price ?? 0, row));
  if (row.scenarios.length > 1) {
    const porCenario = row.scenarios.map((scenario) => ({
      label: scenario.label,
      expressao: faixaFormula(
        scenario.segments.length ? scenario.segments : [{ threshold: 0, ...scenario }],
        line,
        valueOf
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
  return numeroOuFormula(faixaFormula(row.segments, line, valueOf), atQuoted);
}

function numeroOuFormula(expressao: string, result: number) {
  return /^[\d.]+$/.test(expressao) ? result : { formula: expressao, result };
}

// Da faixa mais alta pra mais baixa: o ultimo else e a faixa de baixo.
function faixaFormula(
  segments: PriceSegment[],
  line: number,
  valueOf: (segment: PriceSegment) => number
) {
  const values = segments.map(valueOf);
  if (!values.length) return "0";
  if (values.every((value) => toCents(value) === toCents(values[0]))) return String(values[0]);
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
// fora, lucro contra o custo. Custo vazio? A formula continua valendo - o cliente
// digita o custo na coluna C e a margem aparece.
function formulas(row: PricingSheetRow, line: number) {
  if (row.price == null || row.commissionRate == null) return {};
  const cost = row.cost ?? 0;
  const fees = round2(
    round2(row.price * row.commissionRate) + row.fixedFee
      + round2(row.price * row.taxRate) + round2(row.price * row.extraRate) + row.extraFixedFee
  );
  const receives = round2(row.price - fees - row.shipping);
  const profit = round2(receives - cost);
  return {
    fees: {
      formula: `ROUND($${COL.price}${line}*$${COL.commissionRate}${line},2)+$${COL.fixedFee}${line}+ROUND($${COL.price}${line}*$${COL.taxRate}${line},2)+ROUND($${COL.price}${line}*$${COL.extraRate}${line},2)+$${COL.extraFixedFee}${line}`,
      result: fees
    },
    receives: { formula: `$${COL.price}${line}-$${COL.fees}${line}-$${COL.shipping}${line}`, result: receives },
    profit: { formula: `$${COL.receives}${line}-$${COL.cost}${line}`, result: profit },
    marginPercent: {
      formula: `IF($${COL.price}${line}>0,$${COL.profit}${line}/$${COL.price}${line},"")`,
      result: row.price > 0 ? profit / row.price : 0
    },
    // Formula reversa: custo + fixos + frete, dividido por 1 menos todos os
    // percentuais. Responde "por quanto eu preciso vender", sem iterar. Fica em
    // branco quando nao ha margem desejada ou quando os percentuais somam 100%
    // ou mais (nenhum preco fecha essa conta).
    targetPrice: {
      formula: targetPriceFormula(row, line),
      result: targetPrice(row) ?? ""
    }
  };
}

// Sem degrau: a conta e direta e usa as celulas, entao mexer numa premissa
// (comissao, imposto) muda o alvo junto.
const NO_SOLUTION = "999999999";

function targetPriceFormula(row: PricingSheetRow, line: number): string {
  const guard = (rate: number | string) =>
    `AND($${COL.desiredMarginRate}${line}>0,1-${rate}-$${COL.taxRate}${line}-$${COL.extraRate}${line}-$${COL.desiredMarginRate}${line}>0)`;
  // Com lista suspensa, cada cenario tem o seu alvo: o preco que fecha a margem
  // no Classico nao e o mesmo do Premium (frete e comissao diferentes). So vale
  // a forma compacta quando NENHUM cenario tem degrau - ai as celulas de
  // comissao/frete ja seguem o cenario e o alvo vai junto de graca.
  if (row.scenarios.length > 1 && row.scenarios.some((scenario) => scenario.segments.length > 1)) {
    return row.scenarios.slice(0, -1).reduceRight(
      (fallback, scenario) =>
        `IF($${COL.selectedScenario}${line}="${scenario.label}",${alvoDoCenario(scenario, line)},${fallback})`,
      alvoDoCenario(row.scenarios[row.scenarios.length - 1], line)
    );
  }
  if (row.segments.length < 2) {
    return `IF(${guard(`$${COL.commissionRate}${line}`)},($${COL.cost}${line}+$${COL.fixedFee}${line}+$${COL.extraFixedFee}${line}+$${COL.shipping}${line})/(1-$${COL.commissionRate}${line}-$${COL.taxRate}${line}-$${COL.extraRate}${line}-$${COL.desiredMarginRate}${line}),"")`;
  }
  return alvoPorFaixas(row.segments, line);
}

function alvoPorFaixas(
  segments: PriceSegment[],
  line: number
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
  const frete = (segment: PriceSegment) => freteUnico ? `$${COL.shipping}${line}` : segment.shipping;
  const candidates = segments.map((segment, index) => {
    const denominator = `1-${taxa(segment)}-$${COL.taxRate}${line}-$${COL.extraRate}${line}-$${COL.desiredMarginRate}${line}`;
    // Denominador entre parenteses: sem eles o Excel lia "/1-taxa-..." como
    // dividir por 1 e subtrair, e o alvo recalculado saia errado (o valor em
    // cache, feito em JS, escondia o erro ate alguem mexer na linha).
    const alvo = `($${COL.cost}${line}+${segment.fixedFee}+$${COL.extraFixedFee}${line}+${frete(segment)})/(${denominator})`;
    const proxima = segments[index + 1];
    const dentroDaFaixa = proxima
      ? `IF(${alvo}<${proxima.threshold},MAX(${alvo},${segment.threshold}),${NO_SOLUTION})`
      : `MAX(${alvo},${segment.threshold})`;
    return `IF(AND($${COL.desiredMarginRate}${line}>0,${denominator}>0),${dentroDaFaixa},${NO_SOLUTION})`;
  });
  const menor = `MIN(${candidates.join(",")})`;
  return `IF(${menor}<${NO_SOLUTION},${menor},"")`;
}

function alvoDoCenario(
  scenario: SheetScenario,
  line: number
) {
  const segments = scenario.segments.length ? scenario.segments : [{ threshold: 0, ...scenario }];
  return alvoPorFaixas(segments, line);
}

function targetPrice(row: PricingSheetRow) {
  if (row.commissionRate == null || !row.desiredMarginRate) return null;
  // O valor cacheado e o do cenario que a rodada escolheu - e o que o cliente ve
  // antes de mexer na lista suspensa.
  const escolhido = row.scenarios.find((scenario) => scenario.label === row.selectedScenario);
  const premissas = escolhido ?? {
    commissionRate: row.commissionRate,
    fixedFee: row.fixedFee,
    shipping: row.shipping,
    segments: row.segments
  };
  const custos = (row.cost ?? 0) + row.extraFixedFee;
  const alvoDe = (segment: { commissionRate: number; fixedFee: number; shipping: number }) => {
    const denominator = 1 - segment.commissionRate - row.taxRate - row.extraRate - row.desiredMarginRate!;
    return denominator > 0 ? (custos + segment.fixedFee + segment.shipping) / denominator : null;
  };
  if (premissas.segments.length < 2) {
    const alvo = alvoDe(premissas);
    return alvo == null ? null : round2(alvo);
  }
  const candidatos = premissas.segments.map((segment, index) => {
    const alvo = alvoDe(segment);
    if (alvo == null) return Infinity;
    const proxima = premissas.segments[index + 1];
    return proxima ? (alvo < proxima.threshold ? Math.max(alvo, segment.threshold) : Infinity)
      : Math.max(alvo, segment.threshold);
  });
  const menor = Math.min(...candidatos);
  return Number.isFinite(menor) ? round2(menor) : null;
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
        type: "expression", priority: 2, formulae: [`AND($${COL.price}${first}>0,$${COL.desiredMarginRate}${first}>0,$${COL.marginPercent}${first}<$${COL.desiredMarginRate}${first})`],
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
