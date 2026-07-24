import { blingFetch } from "@/lib/bling-client";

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
