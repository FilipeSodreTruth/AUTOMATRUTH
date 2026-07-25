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

export interface BlingVariationDetail {
  id: number;
  codigo?: string;
  nome?: string;
  preco?: number;
  precoCusto?: number;
  estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number };
  variacao?: { nome?: string };
}

export interface BlingProductDetail {
  id: number;
  codigo?: string;
  nome?: string;
  preco?: number;
  precoCusto?: number;
  gtin?: string;
  marca?: string;
  estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number };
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
  variations: MappedVariation[];
}

function stockOf(estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number }): number | undefined {
  const value = estoque?.saldoFisicoTotal ?? estoque?.saldoVirtualTotal;
  return typeof value === "number" ? Math.round(value) : undefined;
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
    cost: typeof detail.precoCusto === "number" ? detail.precoCusto : undefined,
    stock: stockOf(detail.estoque),
    gtin: detail.gtin || undefined,
    ncm: detail.tributacao?.ncm || undefined,
    brand: detail.marca || undefined,
    variations: (detail.variacoes || []).map((v) => ({
      blingProductId: String(v.id),
      sku: v.codigo || undefined,
      originalName: v.variacao?.nome ? `${detail.nome || ""} - ${v.variacao.nome}`.trim() : v.nome || v.codigo || `Variacao ${v.id}`,
      price: typeof v.preco === "number" ? v.preco : undefined,
      cost: typeof v.precoCusto === "number" ? v.precoCusto : undefined,
      stock: stockOf(v.estoque)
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

// Mescla o custo vindo do Bling na chave "Custo" do rawSpreadsheetData,
// preservando as demais chaves (planilha original) - e a chave que
// lib/pricing-engine.ts e generate-ml-prices/route.ts ja leem hoje.
function mergeCostIntoRawSpreadsheetData(existingRaw: string | null, cost: number | undefined): string | null {
  const data = fromJsonString<Record<string, unknown>>(existingRaw, {});
  if (cost !== undefined) data.Custo = cost;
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

  if (existing) {
    await prisma.productReview.update({
      where: { id: existing.id },
      data: { ...shared, rawSpreadsheetData: mergeCostIntoRawSpreadsheetData(existing.rawSpreadsheetData, data.cost) }
    });
    return { action: "updated", name: data.originalName, sku: data.sku };
  }

  await prisma.productReview.create({
    data: {
      ...shared,
      rowId: `bling-${blingProductId}`,
      status: "pending_review",
      projectId,
      rawSpreadsheetData: data.cost !== undefined ? toJsonString({ Custo: data.cost }) : null
    }
  });
  return { action: "created", name: data.originalName, sku: data.sku };
}

export interface ImportSummary {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ name: string; error: string }>;
}

// Importa TODOS os produtos do Bling do projeto para ProductReview. Continua
// mesmo se um item falhar (erro vai pro resumo); produto sem codigo/SKU e
// pulado (mesma exigencia do export - ver lib/bling-api-export.ts).
export async function importBlingProducts(projectId: string): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, skipped: 0, errors: [] };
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
      if (parentResult.action === "created") summary.created += 1;
      else summary.updated += 1;

      for (const variation of mapped.variations) {
        if (!variation.sku) {
          summary.skipped += 1;
          continue;
        }
        const childResult = await upsertOne(projectId, variation.blingProductId, { ...variation, relationType: "variation" }, mapped.sku);
        if (childResult.action === "created") summary.created += 1;
        else summary.updated += 1;
      }
    } catch (error) {
      summary.errors.push({ name: item.nome || item.codigo || String(item.id), error: error instanceof Error ? error.message : "Falha desconhecida." });
    }
  }

  return summary;
}
