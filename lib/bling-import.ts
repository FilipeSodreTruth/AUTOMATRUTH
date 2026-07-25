import { blingFetch } from "@/lib/bling-client";
import { prisma } from "@/lib/prisma";
import { toJsonString, fromJsonString } from "@/lib/json";

const PAGE_SIZE = 100;

export interface BlingProductSummary {
  id: number;
  codigo?: string;
  nome?: string;
}

// Lista TODOS os produtos ativos do Bling do projeto, paginando ate a ultima
// pagina (Bling devolve no maximo 100 por pagina). Erro numa pagina interrompe
// a listagem - o chamador (importBlingProducts) decide como reportar.
export async function listBlingProducts(projectId: string): Promise<BlingProductSummary[]> {
  const all: BlingProductSummary[] = [];
  let pagina = 1;
  for (;;) {
    const res = await blingFetch<{ data?: BlingProductSummary[] }>("/produtos", { query: { pagina, limite: PAGE_SIZE } }, projectId);
    if (!res.ok) throw new Error(`Falha ao listar produtos do Bling (HTTP ${res.status}).`);
    const page = res.body?.data || [];
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
    pagina += 1;
  }
  return all;
}

// pesoLiquido/pesoBruto/dimensoes: confirmados contra uma conta Bling real
// (GET /produtos/{id}) - pesoLiquido/pesoBruto ficam no nivel raiz (kg),
// dimensoes.{largura,altura,profundidade} em cm. estoque so tras
// saldoVirtualTotal (nao ha saldoFisicoTotal na resposta real, apesar do
// nome sugerir - o codigo aqui mantem os dois por seguranca/defensividade).
export interface BlingVariationDetail {
  id: number;
  codigo?: string;
  nome?: string;
  preco?: number;
  // O custo REAL fica em fornecedor.precoCusto (aba "Fornecedores" no Bling) -
  // confirmado contra uma conta real. O campo precoCusto no nivel raiz existe
  // no schema mas fica sempre 0/ausente na pratica; mantido so como fallback.
  precoCusto?: number;
  fornecedor?: { precoCusto?: number };
  estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number };
  pesoLiquido?: number;
  pesoBruto?: number;
  dimensoes?: { largura?: number; altura?: number; profundidade?: number };
  variacao?: { nome?: string };
}

export interface BlingProductDetail {
  id: number;
  codigo?: string;
  nome?: string;
  preco?: number;
  precoCusto?: number;
  fornecedor?: { precoCusto?: number };
  gtin?: string;
  marca?: string;
  estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number };
  pesoLiquido?: number;
  pesoBruto?: number;
  dimensoes?: { largura?: number; altura?: number; profundidade?: number };
  tributacao?: { ncm?: string };
  variacoes?: BlingVariationDetail[];
}

// So o detalhe (GET /produtos/{id}) traz precoCusto e variacoes - a listagem
// (GET /produtos) so traz id/codigo/nome. Por isso a importacao busca o
// detalhe de cada item da listagem.
export async function getBlingProductDetail(blingId: number, projectId: string): Promise<BlingProductDetail | null> {
  const res = await blingFetch<{ data?: BlingProductDetail }>(`/produtos/${blingId}`, {}, projectId);
  if (!res.ok) return null;
  return res.body?.data ?? null;
}

export interface MappedVariation {
  blingProductId: string;
  sku?: string;
  originalName: string;
  price?: number;
  cost?: number;
  stock?: number;
  pesoLiquido?: number;
  pesoBruto?: number;
  largura?: number;
  altura?: number;
  profundidade?: number;
}

export interface MappedProduct {
  blingProductId: string;
  sku?: string;
  originalName: string;
  price?: number;
  cost?: number;
  stock?: number;
  gtin?: string;
  ncm?: string;
  brand?: string;
  pesoLiquido?: number;
  pesoBruto?: number;
  largura?: number;
  altura?: number;
  profundidade?: number;
  variations: MappedVariation[];
}

function stockOf(estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number }): number | undefined {
  const value = estoque?.saldoFisicoTotal ?? estoque?.saldoVirtualTotal;
  return typeof value === "number" ? Math.round(value) : undefined;
}

function numOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

// Converte o detalhe cru do Bling pro shape que o ProductReview entende. Funcao
// pura (sem I/O) - facil de testar e de ajustar se o schema real do Bling
// divergir do documentado (ver nota de implementacao no plano).
export function mapBlingProductToReview(detail: BlingProductDetail): MappedProduct {
  return {
    blingProductId: String(detail.id),
    sku: detail.codigo || undefined,
    originalName: detail.nome || detail.codigo || `Produto Bling ${detail.id}`,
    price: typeof detail.preco === "number" ? detail.preco : undefined,
    cost: numOrUndefined(detail.fornecedor?.precoCusto ?? detail.precoCusto),
    stock: stockOf(detail.estoque),
    gtin: detail.gtin || undefined,
    ncm: detail.tributacao?.ncm || undefined,
    brand: detail.marca || undefined,
    pesoLiquido: numOrUndefined(detail.pesoLiquido),
    pesoBruto: numOrUndefined(detail.pesoBruto),
    largura: numOrUndefined(detail.dimensoes?.largura),
    altura: numOrUndefined(detail.dimensoes?.altura),
    profundidade: numOrUndefined(detail.dimensoes?.profundidade),
    variations: (detail.variacoes || []).map((v) => ({
      blingProductId: String(v.id),
      sku: v.codigo || undefined,
      originalName: v.variacao?.nome ? `${detail.nome || ""} - ${v.variacao.nome}`.trim() : v.nome || v.codigo || `Variacao ${v.id}`,
      price: typeof v.preco === "number" ? v.preco : undefined,
      cost: numOrUndefined(v.fornecedor?.precoCusto ?? v.precoCusto),
      stock: stockOf(v.estoque),
      pesoLiquido: numOrUndefined(v.pesoLiquido),
      pesoBruto: numOrUndefined(v.pesoBruto),
      largura: numOrUndefined(v.dimensoes?.largura),
      altura: numOrUndefined(v.dimensoes?.altura),
      profundidade: numOrUndefined(v.dimensoes?.profundidade)
    }))
  };
}

interface ProductReviewMatch {
  id: string;
  sku: string | null;
  blingProductId: string | null;
  rawSpreadsheetData: string | null;
}

// Acha o ProductReview existente deste produto Bling no projeto: por
// blingProductId (produto ja exportado antes) e, na ausencia, por sku
// (importado via planilha, nunca exportado). NUNCA casa por rowId - rowId vem
// da planilha de origem e nao tem relacao com o codigo do Bling.
async function findMatchingProductReview(projectId: string, blingProductId: string, sku?: string): Promise<ProductReviewMatch | null> {
  const byBlingId = await prisma.productReview.findFirst({
    where: { projectId, blingProductId },
    select: { id: true, sku: true, blingProductId: true, rawSpreadsheetData: true }
  });
  if (byBlingId) return byBlingId;
  if (!sku) return null;
  return prisma.productReview.findFirst({
    where: { projectId, sku },
    select: { id: true, sku: true, blingProductId: true, rawSpreadsheetData: true }
  });
}

// Campos que so existem dentro de rawSpreadsheetData (sem coluna propria no
// ProductReview): custo (lido por lib/pricing-engine.ts e
// generate-ml-prices/route.ts) e peso/dimensoes (lidos por
// components/ProductSheetDataPanel.tsx via as chaves curtas abaixo).
interface RawSheetFields {
  cost?: number;
  pesoLiquido?: number;
  pesoBruto?: number;
  largura?: number;
  altura?: number;
  profundidade?: number;
}

function rawSheetPatch(fields: RawSheetFields): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (fields.cost !== undefined) patch.Custo = fields.cost;
  if (fields.pesoLiquido !== undefined) patch.PesoLiquido = fields.pesoLiquido;
  if (fields.pesoBruto !== undefined) patch.PesoBruto = fields.pesoBruto;
  if (fields.largura !== undefined) patch.Largura = fields.largura;
  if (fields.altura !== undefined) patch.Altura = fields.altura;
  if (fields.profundidade !== undefined) patch.Profundidade = fields.profundidade;
  return patch;
}

// Mescla os campos vindos do Bling que so vivem em rawSpreadsheetData,
// preservando as demais chaves (planilha original).
function mergeIntoRawSpreadsheetData(existingRaw: string | null, fields: RawSheetFields): string | null {
  const data = fromJsonString<Record<string, unknown>>(existingRaw, {});
  Object.assign(data, rawSheetPatch(fields));
  return Object.keys(data).length ? toJsonString(data) : existingRaw;
}

export type ImportAction = "created" | "updated";
export interface ImportItemResult {
  action: ImportAction;
  name: string;
  sku?: string;
}

interface UpsertInput {
  sku?: string;
  originalName: string;
  price?: number;
  cost?: number;
  stock?: number;
  gtin?: string;
  ncm?: string;
  brand?: string;
  pesoLiquido?: number;
  pesoBruto?: number;
  largura?: number;
  altura?: number;
  profundidade?: number;
  // "parent" | "simple" | "variation" - sempre explicito. NUNCA deixar
  // null/ausente: getProductQueue e a pagina de produto filtram por
  // `relationType: { not: "variation" }`, e no Postgres essa comparacao
  // EXCLUI linhas com relationType NULL (semantica de 3 valores do SQL) -
  // produto pai/simples sem isso preenchido some da Lista e da navegacao.
  relationType: string;
}

// Cria ou atualiza UM ProductReview (produto pai ou variacao) a partir do
// produto/variacao mapeado. Em UPDATE so mexe nos campos "de fonte Bling" -
// nunca em titulo/descricao de IA, imagens ou status de curadoria (essas
// chaves simplesmente nao aparecem no objeto `data` do update).
async function upsertOne(projectId: string, blingProductId: string, data: UpsertInput, parentSku?: string): Promise<ImportItemResult> {
  const existing = await findMatchingProductReview(projectId, blingProductId, data.sku);
  const shared = {
    sku: data.sku ?? null,
    originalName: data.originalName,
    price: data.price ?? null,
    cost: data.cost ?? null,
    stock: data.stock ?? null,
    gtin: data.gtin ?? null,
    ncm: data.ncm ?? null,
    brand: data.brand ?? null,
    blingProductId,
    relationType: data.relationType,
    ...(parentSku ? { parentSku } : {})
  };

  const sheetFields: RawSheetFields = {
    cost: data.cost,
    pesoLiquido: data.pesoLiquido,
    pesoBruto: data.pesoBruto,
    largura: data.largura,
    altura: data.altura,
    profundidade: data.profundidade
  };

  if (existing) {
    await prisma.productReview.update({
      where: { id: existing.id },
      data: { ...shared, rawSpreadsheetData: mergeIntoRawSpreadsheetData(existing.rawSpreadsheetData, sheetFields) }
    });
    return { action: "updated", name: data.originalName, sku: data.sku };
  }

  const createPatch = rawSheetPatch(sheetFields);
  await prisma.productReview.create({
    data: {
      ...shared,
      rowId: `bling-${blingProductId}`,
      status: "pending_review",
      projectId,
      rawSpreadsheetData: Object.keys(createPatch).length ? toJsonString(createPatch) : null
    }
  });
  return { action: "created", name: data.originalName, sku: data.sku };
}

export interface ImportSummary {
  created: number;
  updated: number;
  products: { created: number; updated: number };
  variations: { created: number; updated: number };
  skipped: number;
  errors: Array<{ name: string; error: string }>;
}

// Importa TODOS os produtos do Bling do projeto para ProductReview. Continua
// mesmo se um item falhar (erro vai pro resumo); produto sem codigo/SKU e
// pulado (mesma exigencia do export - ver lib/bling-api-export.ts).
export async function importBlingProducts(projectId: string): Promise<ImportSummary> {
  const summary: ImportSummary = {
    created: 0,
    updated: 0,
    products: { created: 0, updated: 0 },
    variations: { created: 0, updated: 0 },
    skipped: 0,
    errors: []
  };
  const products = await listBlingProducts(projectId);

  for (const item of products) {
    if (!item.codigo) {
      summary.skipped += 1;
      continue;
    }
    try {
      const detail = await getBlingProductDetail(item.id, projectId);
      if (!detail) {
        summary.errors.push({ name: item.nome || item.codigo, error: "Falha ao buscar detalhe do produto." });
        continue;
      }
      const mapped = mapBlingProductToReview(detail);
      const parentResult = await upsertOne(projectId, mapped.blingProductId, {
        ...mapped,
        relationType: mapped.variations.length ? "parent" : "simple"
      });
      if (parentResult.action === "created") {
        summary.created += 1;
        summary.products.created += 1;
      } else {
        summary.updated += 1;
        summary.products.updated += 1;
      }

      for (const variation of mapped.variations) {
        if (!variation.sku) {
          summary.skipped += 1;
          continue;
        }
        const childResult = await upsertOne(projectId, variation.blingProductId, { ...variation, relationType: "variation" }, mapped.sku);
        if (childResult.action === "created") {
          summary.created += 1;
          summary.variations.created += 1;
        } else {
          summary.updated += 1;
          summary.variations.updated += 1;
        }
      }
    } catch (error) {
      summary.errors.push({ name: item.nome || item.codigo || String(item.id), error: error instanceof Error ? error.message : "Falha desconhecida." });
    }
  }

  return summary;
}
