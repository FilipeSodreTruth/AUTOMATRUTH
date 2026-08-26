import type ExcelJS from "exceljs";
import type { PricingDecisionInput } from "@/lib/pricing-decision-view";
import type { ShopeePricingTableResult } from "@/components/ShopeePricingTable";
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
    })
  };
}

// Agrupa os precos cotados por (taxa fixa, frete) - sao esses que o ML muda por
// faixa; a comissao% e propriedade da categoria e so acompanha. O segmento que
// contem o preco cotado recebe os valores da PROPRIA linha, pra planilha
// continuar reproduzindo a tela centavo a centavo nesse preco.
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
    if (last && toCents(last.fixedFee) === toCents(fixedFee) && toCents(last.shipping) === toCents(shipping)) continue;
    segments.push({
      threshold: segments.length === 0 ? 0 : point.price,
      commissionRate: (point.saleFeeAmount - fixedFee) / point.price,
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
};

// No ML o sale_fee_amount ja inclui a taxa fixa (sale_fee_details.fixed_fee) -
// e so ele que a tela subtrai (toPricingDecision).
export function buildMlSheetRow(result: MlSheetInput): PricingSheetRow {
  return toRow({
    ...result,
    marketplaceFeeTotal: result.marketplaceFeeAmount || 0,
    // A rota copia o quoteMetadata do cenario escolhido pra rawMarketplaceFee, e
    // e la que o motor guarda o caminho de precos que ele cotou.
    quotePath: quotePathFrom(result.rawMarketplaceFee)
  });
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
  & { desiredMarginPercent?: number | null };
type TikTokSheetInput = Omit<TikTokPricingTableResult, "productReview" | "id" | "productReviewId">
  & { desiredMarginPercent?: number | null };

export const buildShopeeSheetRow: (result: ShopeeSheetInput) => PricingSheetRow = buildMarketplaceSheetRow;
export const buildTikTokSheetRow: (result: TikTokSheetInput) => PricingSheetRow = buildMarketplaceSheetRow;

const MONEY = 'R$ #,##0.00';
const PERCENT = "0.00%";

type Role = "id" | "premissa" | "edit" | "calc" | "mercado";

const COLUMNS: { header: string; key: string; width: number; numFmt?: string; role: Role }[] = [
  { header: "SKU", key: "sku", width: 16, role: "id" },
  { header: "Nome", key: "name", width: 38, role: "id" },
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
const HEADER_FILL: Record<Role, string> = {
  id: "FF3F3F46",
  premissa: "FF1F6FB2",
  edit: "FFE8A400",
  calc: "FF6B6B76",
  mercado: "FF6B3FA0"
};

const HEADER_FONT: Record<Role, string> = {
  id: "FFFFFFFF",
  premissa: "FFFFFFFF",
  edit: "FF2B1A00",
  calc: "FFFFFFFF",
  mercado: "FFFFFFFF"
};

const BODY_FILL: Partial<Record<Role, string>> = {
  premissa: "FFD7E8F7",
  edit: "FFFFE38A",
  calc: "FFDDDDE2",
  mercado: "FFE4D8F2"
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
  + "Margem — verde: igual ou acima da desejada · amarelo: abaixo da desejada · vermelho: prejuízo. "
  + "\"Preço p/ margem desejada\" diz por quanto vender para bater a margem; ele fica vermelho quando passa do maior concorrente, e o preço de venda fica âmbar quando você passa do mercado. "
  + "Frete e taxa fixa acompanham a faixa de preço dentro do intervalo que foi cotado; fora dele valem os da ponta mais próxima — em mudança grande de preço, refaça a cotação na tela.";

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
export function addPricingSheet(workbook: ExcelJS.Workbook, name: string, rows: PricingSheetRow[]) {
  const sheet = workbook.addWorksheet(name);
  sheet.columns = COLUMNS.map((column) => ({ key: column.key, width: column.width }));

  const banner = sheet.addRow([BANNER]);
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
  if (row.segments.length < 2) return {};
  return {
    commissionRate: stepCell(row, line, (segment) => segment.commissionRate),
    fixedFee: stepCell(row, line, (segment) => segment.fixedFee),
    shipping: stepCell(row, line, (segment) => segment.shipping)
  };
}

function stepCell(
  row: PricingSheetRow,
  line: number,
  valueOf: (segment: PriceSegment) => number
) {
  const values = row.segments.map(valueOf);
  const atQuoted = valueOf(segmentAt(row, row.price ?? 0));
  if (values.every((value) => toCents(value) === toCents(values[0]))) return atQuoted;
  // Da faixa mais alta pra mais baixa: o ultimo else e a faixa de baixo.
  const formula = row.segments.slice(1).reverse().reduce(
    (fallback, segment) => `IF($J${line}>=${segment.threshold},${valueOf(segment)},${fallback})`,
    String(values[0])
  );
  return { formula, result: atQuoted };
}

function segmentAt(row: PricingSheetRow, price: number) {
  const found = [...row.segments].reverse().find((segment) => price >= segment.threshold);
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
      formula: `ROUND($J${line}*$D${line},2)+$E${line}+ROUND($J${line}*$G${line},2)+ROUND($J${line}*$H${line},2)+$I${line}`,
      result: fees
    },
    receives: { formula: `$J${line}-$K${line}-$F${line}`, result: receives },
    profit: { formula: `$L${line}-$C${line}`, result: profit },
    marginPercent: {
      formula: `IF($J${line}>0,$M${line}/$J${line},"")`,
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

function targetPriceFormula(row: PricingSheetRow, line: number) {
  const guard = (rate: number | string) =>
    `AND($O${line}>0,1-${rate}-$G${line}-$H${line}-$O${line}>0)`;
  if (row.segments.length < 2) {
    return `IF(${guard(`$D${line}`)},($C${line}+$E${line}+$I${line}+$F${line})/(1-$D${line}-$G${line}-$H${line}-$O${line}),"")`;
  }
  // Com degrau, cada faixa tem o SEU preco-alvo, e ele so vale se cair dentro da
  // propria faixa - senao aquela faixa nao tem solucao. Onde nao tem, a resposta
  // e o inicio da faixa de cima. Por isso as taxas entram como constante da
  // faixa, nao como referencia de celula (a celula vale no preco atual, nao no
  // preco-alvo). Ver spec de frete-por-faixa.
  // Taxa arredondada so aqui, pra formula nao virar um numero de 17 digitos - o
  // erro fica na quarta casa do centavo. A coluna D continua na precisao cheia,
  // que e a que precisa reproduzir a tela.
  const taxa = (segment: PriceSegment) => segment.commissionRate.toFixed(6);
  const candidates = row.segments.map((segment, index) => {
    const alvo = `($C${line}+${segment.fixedFee}+$I${line}+${segment.shipping})` +
      `/(1-${taxa(segment)}-$G${line}-$H${line}-$O${line})`;
    const proxima = row.segments[index + 1];
    return proxima
      ? `IF(${alvo}<${proxima.threshold},MAX(${alvo},${segment.threshold}),${NO_SOLUTION})`
      : `MAX(${alvo},${segment.threshold})`;
  });
  const topo = row.segments[row.segments.length - 1];
  return `IF(${guard(taxa(topo))},MIN(${candidates.join(",")}),"")`;
}

function targetPrice(row: PricingSheetRow) {
  if (row.commissionRate == null || !row.desiredMarginRate) return null;
  const custos = (row.cost ?? 0) + row.extraFixedFee;
  const alvoDe = (segment: { commissionRate: number; fixedFee: number; shipping: number }) => {
    const denominator = 1 - segment.commissionRate - row.taxRate - row.extraRate - row.desiredMarginRate!;
    return denominator > 0 ? (custos + segment.fixedFee + segment.shipping) / denominator : null;
  };
  if (row.segments.length < 2) {
    const alvo = alvoDe({ commissionRate: row.commissionRate, fixedFee: row.fixedFee, shipping: row.shipping });
    return alvo == null ? null : round2(alvo);
  }
  const candidatos = row.segments.map((segment, index) => {
    const alvo = alvoDe(segment);
    if (alvo == null) return Infinity;
    const proxima = row.segments[index + 1];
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
    ref: `N${first}:N${lastRow}`,
    rules: [
      {
        type: "expression", priority: 1, formulae: [`AND($J${first}>0,$M${first}<0)`],
        style: { fill: solid("FFF8D7DA"), font: { bold: true, color: { argb: "FF842029" } } }
      },
      {
        type: "expression", priority: 2, formulae: [`AND($J${first}>0,$O${first}>0,$N${first}<$O${first})`],
        style: { fill: solid("FFFFF3CD"), font: { bold: true, color: { argb: "FF8A6100" } } }
      },
      {
        type: "expression", priority: 3, formulae: [`AND($J${first}>0,$M${first}>=0)`],
        style: { fill: solid("FFD1E7DD"), font: { bold: true, color: { argb: "FF0F5132" } } }
      }
    ]
  });
  // Preco acima do maior concorrente: a margem pode ter melhorado, mas o anuncio
  // saiu do mercado - o outro lado da mesma decisao.
  sheet.addConditionalFormatting({
    ref: `J${first}:J${lastRow}`,
    rules: [
      {
        type: "expression", priority: 5, formulae: [`AND($S${first}>0,$J${first}>$S${first})`],
        style: { fill: solid("FFFFE8CC") }
      }
    ]
  });
  // Nem sempre a margem desejada cabe neste mercado: se o proprio preco-alvo ja
  // passa do maior concorrente, o problema nao e o preco, e a margem pedida.
  sheet.addConditionalFormatting({
    ref: `P${first}:P${lastRow}`,
    rules: [
      {
        type: "expression", priority: 6, formulae: [`AND($S${first}>0,$P${first}>$S${first})`],
        style: { font: { bold: true, color: { argb: "FF842029" } } }
      }
    ]
  });
  sheet.addConditionalFormatting({
    ref: `J${first}:J${lastRow}`,
    rules: [
      {
        type: "expression", priority: 4, formulae: [`AND($J${first}>0,$M${first}<0)`],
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
