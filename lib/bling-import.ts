import type { Prisma } from "@prisma/client";
import { blingFetch } from "@/lib/bling-client";
import { fetchImageBytes } from "@/lib/image-rehost";
import { prisma } from "@/lib/prisma";
import { uploadImage } from "@/lib/supabase-storage";
import { toJsonString, fromJsonString } from "@/lib/json";

const PAGE_SIZE = 100;

export interface BlingProductSummary {
  id: number;
  codigo?: string;
  nome?: string;
  // Confirmado contra uma conta real: GET /produtos lista TAMBEM as variacoes
  // como itens proprios (alem de virem embutidas em detail.variacoes do pai).
  // Uma variacao listada assim traz idProdutoPai preenchido - so os produtos
  // pai/simples de verdade vem sem esse campo. importBlingProducts filtra
  // esses itens fora da listagem principal (ja sao tratados via
  // mapped.variations, dentro do processamento do pai) - sem o filtro, cada
  // variacao seria reprocessada como se fosse um produto solto, sobrescrevendo
  // seu proprio relationType de volta pra "simple".
  idProdutoPai?: number;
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
  precoCusto?: number | null;
  fornecedor?: { precoCusto?: number | null };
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
  precoCusto?: number | null;
  fornecedor?: { precoCusto?: number | null };
  gtin?: string;
  marca?: string;
  estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number };
  pesoLiquido?: number;
  pesoBruto?: number;
  dimensoes?: { largura?: number; altura?: number; profundidade?: number };
  tributacao?: { ncm?: string };
  variacoes?: BlingVariationDetail[];
  // Confirmado contra uma conta real (GET /produtos/{id}): os links em
  // internas[].link sao URLs assinadas da S3 do Bling com validade curta
  // (~10 dias) - NUNCA persistir direto, sempre baixar e re-hospedar no
  // nosso Storage (ver rehostReviewImage).
  midia?: { imagens?: { internas?: { link?: string }[] } };
  // Confirmar contra uma resposta real do GET /produtos/{id} antes de subir
  // pra producao - o(s) nome(s) exato(s) de campo pode divergir do
  // documentado (ver Step 3 do plano).
  descricaoCurta?: string;
  descricaoComplementar?: string;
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
  cost?: number | null;
  costProvided: boolean;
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
  cost?: number | null;
  costProvided: boolean;
  stock?: number;
  gtin?: string;
  ncm?: string;
  brand?: string;
  pesoLiquido?: number;
  pesoBruto?: number;
  largura?: number;
  altura?: number;
  profundidade?: number;
  // So a foto do produto pai/simples - o suficiente pra identificar o produto
  // na tela de precificacao (variacoes nao aparecem la, entao nao tem pq
  // buscar foto delas).
  imageLink?: string;
  // Idem foto: so o produto pai/simples. A tela de precificacao le esta
  // chave dentro de rawSpreadsheetData (ver mergeBlingDescriptionIntoRawSpreadsheetData).
  description?: string;
  variations: MappedVariation[];
}

function stockOf(estoque?: { saldoFisicoTotal?: number; saldoVirtualTotal?: number }): number | undefined {
  const value = estoque?.saldoFisicoTotal ?? estoque?.saldoVirtualTotal;
  return typeof value === "number" ? Math.round(value) : undefined;
}

function numOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

function firstImageLink(midia?: BlingProductDetail["midia"]): string | undefined {
  const link = midia?.imagens?.internas?.[0]?.link;
  return typeof link === "string" && link.trim() ? link.trim() : undefined;
}

// descricaoComplementar e documentado pelo Bling como campo rico/HTML - nunca
// persistir a marcacao crua (ela alimenta direto o textarea de descricao e a
// geracao de IA). Mesma implementacao de lib/enrich-product.ts,
// app/api/images/pending/route.ts e app/api/images/art-direction/route.ts
// (copia local proposital - ver comentario nesses arquivos).
function stripHtml(html: string | null | undefined) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

// Prefere descricaoComplementar (texto mais completo) sobre descricaoCurta
// quando os dois vierem preenchidos.
export function extractBlingDescription(detail: BlingProductDetail): string | undefined {
  const complementar = stripHtml(detail.descricaoComplementar);
  if (complementar) return complementar;
  const curta = stripHtml(detail.descricaoCurta);
  return curta || undefined;
}

function readCostSource(input: {
  precoCusto?: number | null;
  fornecedor?: { precoCusto?: number | null };
}): { provided: boolean; value: number | null | undefined } {
  if (
    input.fornecedor &&
    Object.prototype.hasOwnProperty.call(input.fornecedor, "precoCusto")
  ) {
    return { provided: true, value: input.fornecedor.precoCusto };
  }
  if (Object.prototype.hasOwnProperty.call(input, "precoCusto")) {
    return { provided: true, value: input.precoCusto };
  }
  return { provided: false, value: undefined };
}

// Converte o detalhe cru do Bling pro shape que o ProductReview entende. Funcao
// pura (sem I/O) - facil de testar e de ajustar se o schema real do Bling
// divergir do documentado (ver nota de implementacao no plano).
export function mapBlingProductToReview(detail: BlingProductDetail): MappedProduct {
  const cost = readCostSource(detail);
  return {
    blingProductId: String(detail.id),
    sku: detail.codigo || undefined,
    originalName: detail.nome || detail.codigo || `Produto Bling ${detail.id}`,
    price: typeof detail.preco === "number" ? detail.preco : undefined,
    cost: cost.value === null ? null : numOrUndefined(cost.value),
    costProvided: cost.provided,
    stock: stockOf(detail.estoque),
    gtin: detail.gtin || undefined,
    ncm: detail.tributacao?.ncm || undefined,
    brand: detail.marca || undefined,
    pesoLiquido: numOrUndefined(detail.pesoLiquido),
    pesoBruto: numOrUndefined(detail.pesoBruto),
    largura: numOrUndefined(detail.dimensoes?.largura),
    altura: numOrUndefined(detail.dimensoes?.altura),
    profundidade: numOrUndefined(detail.dimensoes?.profundidade),
    imageLink: firstImageLink(detail.midia),
    description: extractBlingDescription(detail),
    variations: (detail.variacoes || []).map((v) => {
      const variationCost = readCostSource(v);
      return {
      blingProductId: String(v.id),
      sku: v.codigo || undefined,
      originalName: v.variacao?.nome ? `${detail.nome || ""} - ${v.variacao.nome}`.trim() : v.nome || v.codigo || `Variacao ${v.id}`,
      price: typeof v.preco === "number" ? v.preco : undefined,
      cost: variationCost.value === null
        ? null
        : numOrUndefined(variationCost.value),
      costProvided: variationCost.provided,
      stock: stockOf(v.estoque),
      pesoLiquido: numOrUndefined(v.pesoLiquido),
      pesoBruto: numOrUndefined(v.pesoBruto),
      largura: numOrUndefined(v.dimensoes?.largura),
      altura: numOrUndefined(v.dimensoes?.altura),
      profundidade: numOrUndefined(v.dimensoes?.profundidade)
    };
    })
  };
}

interface ProductReviewMatch {
  id: string;
  sku: string | null;
  blingProductId: string | null;
  rawSpreadsheetData: string | null;
  cost: number | null;
}

// Acha o ProductReview existente deste produto Bling no projeto: por
// blingProductId (produto ja exportado antes) e, na ausencia, por sku
// (importado via planilha, nunca exportado). NUNCA casa por rowId - rowId vem
// da planilha de origem e nao tem relacao com o codigo do Bling.
async function findMatchingProductReview(projectId: string, blingProductId: string, sku?: string): Promise<ProductReviewMatch | null> {
  const byBlingId = await prisma.productReview.findFirst({
    where: { projectId, blingProductId },
    select: { id: true, sku: true, blingProductId: true, rawSpreadsheetData: true, cost: true }
  });
  if (byBlingId) return byBlingId;
  if (!sku) return null;
  return prisma.productReview.findFirst({
    where: { projectId, sku },
    select: { id: true, sku: true, blingProductId: true, rawSpreadsheetData: true, cost: true }
  });
}

// Campos que so existem dentro de rawSpreadsheetData (sem coluna propria no
// ProductReview): custo (lido por lib/pricing-engine.ts e
// generate-ml-prices/route.ts) e peso/dimensoes (lidos por
// components/ProductSheetDataPanel.tsx via as chaves curtas abaixo).
interface RawSheetFields {
  cost?: number | null;
  costProvided?: boolean;
  // Identidade do produto. Vai pras COLUNAS do ProductReview de qualquer jeito,
  // mas precisa estar tambem na linha: a busca do ML monta a consulta a partir
  // do rawSpreadsheetData (normalizeSpreadsheetRow le Nome/Codigo/GTIN dali),
  // nao das colunas. Sem isso todo produto importado do Bling era barrado no
  // relookup com "sem_dados" e nunca chegava a chamar a API.
  nome?: string;
  sku?: string;
  gtin?: string;
  pesoLiquido?: number;
  pesoBruto?: number;
  largura?: number;
  altura?: number;
  profundidade?: number;
  description?: string;
}

const DESCRIPTION_KEYS = [
  "Principais informações do produto",
  "Principais informacoes do produto"
] as const;

function hasDescriptionValue(data: Record<string, unknown>): boolean {
  return DESCRIPTION_KEYS.some((key) => typeof data[key] === "string" && (data[key] as string).trim());
}

// So grava se a coluna estiver vazia - nunca sobrescreve descricao ja
// escrita manualmente ou gerada por IA. Exportada para reuso pelo script
// de backfill (scripts/backfill-bling-reference-photos-and-descriptions.ts).
export function mergeBlingDescriptionIntoRawSpreadsheetData(
  existingRaw: string | null,
  description: string | undefined
): string | null {
  if (!description) return existingRaw;
  const data = fromJsonString<Record<string, unknown>>(existingRaw, {});
  if (hasDescriptionValue(data)) return existingRaw;
  data["Principais informações do produto"] = description;
  return toJsonString(data);
}

function rawSheetPatch(fields: RawSheetFields): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (fields.costProvided && fields.cost !== null) patch.Custo = fields.cost;
  if (fields.pesoLiquido !== undefined) patch.PesoLiquido = fields.pesoLiquido;
  if (fields.pesoBruto !== undefined) patch.PesoBruto = fields.pesoBruto;
  if (fields.largura !== undefined) patch.Largura = fields.largura;
  if (fields.altura !== undefined) patch.Altura = fields.altura;
  if (fields.profundidade !== undefined) patch.Profundidade = fields.profundidade;
  return patch;
}

// Nome/Codigo/GTIN da linha. Separado do rawSheetPatch porque na ATUALIZACAO eles
// nao podem sobrescrever o que ja esta la: produto que veio de planilha tem a
// identidade da planilha, e o operador pode ja ter curado em cima dela.
function identityPatch(fields: RawSheetFields): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (fields.nome?.trim()) patch.Nome = fields.nome.trim();
  if (fields.sku?.trim()) patch.Codigo = fields.sku.trim();
  if (fields.gtin?.trim()) patch.GTIN = fields.gtin.trim();
  return patch;
}

// Mescla os campos vindos do Bling que so vivem em rawSpreadsheetData,
// preservando as demais chaves (planilha original).
function mergeIntoRawSpreadsheetData(existingRaw: string | null, fields: RawSheetFields): string | null {
  const data = fromJsonString<Record<string, unknown>>(existingRaw, {});
  if (fields.costProvided && fields.cost === null) delete data.Custo;
  Object.assign(data, rawSheetPatch(fields));
  // So preenche identidade que falta - nunca troca a que ja existe.
  for (const [chave, valor] of Object.entries(identityPatch(fields))) {
    if (!String(data[chave] ?? "").trim()) data[chave] = valor;
  }
  if (fields.description && !hasDescriptionValue(data)) {
    data["Principais informações do produto"] = fields.description;
  }
  return Object.keys(data).length ? toJsonString(data) : null;
}

function hasAiReferenceImages(raw: string | null | undefined): boolean {
  return fromJsonString<string[]>(raw ?? null, []).some((u) => typeof u === "string" && u.trim());
}

export type ImportAction = "created" | "updated";
export interface ImportItemResult {
  action: ImportAction;
  name: string;
  sku?: string;
  id: string;
  // false quando o produto ja tem referencia de IA propria (nunca sobrescreve curadoria).
  shouldPopulateImages: boolean;
}

interface UpsertInput {
  sku?: string;
  originalName: string;
  price?: number;
  cost?: number | null;
  costProvided: boolean;
  stock?: number;
  gtin?: string;
  ncm?: string;
  brand?: string;
  pesoLiquido?: number;
  pesoBruto?: number;
  largura?: number;
  altura?: number;
  profundidade?: number;
  description?: string;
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
    costProvided: data.costProvided,
    pesoLiquido: data.pesoLiquido,
    pesoBruto: data.pesoBruto,
    largura: data.largura,
    altura: data.altura,
    profundidade: data.profundidade,
    description: data.description,
    nome: data.originalName,
    sku: data.sku,
    gtin: data.gtin
  };

  if (existing) {
    let shouldPopulateImages = false;
    await prisma.$transaction(async (database) => {
      const current = await database.productReview.findUnique({
        where: { id: existing.id },
        select: {
          id: true,
          cost: true,
          rawSpreadsheetData: true,
          aiReferenceImages: true,
          // So populamos a foto do Bling quando NAO ha candidato ML confirmado
          // vinculado - se houver, deixamos pro fluxo de anuncio cuidar da
          // referencia (decisao do dono do produto, ver Finding 2 da review).
          decisions: {
            where: { decision: "confirmed", candidateId: { not: null } },
            take: 1,
            select: { id: true }
          }
        }
      });
      if (!current) {
        throw new Error("Produto existente não encontrado durante o update.");
      }
      shouldPopulateImages = !hasAiReferenceImages(current.aiReferenceImages) && current.decisions.length === 0;
      await database.productReview.update({
        where: { id: existing.id },
        data: {
          ...shared,
          ...(data.costProvided ? { cost: data.cost ?? null } : {}),
          rawSpreadsheetData: mergeIntoRawSpreadsheetData(
            current.rawSpreadsheetData,
            sheetFields
          )
        }
      });
      if (
        data.relationType !== "variation" &&
        data.costProvided &&
        data.cost !== current.cost
      ) {
        await invalidateApprovalsWithDifferentCost(
          database,
          existing.id,
          data.cost == null ? null : Math.round(data.cost * 100)
        );
      }
    }, { isolationLevel: "Serializable" });
    return { action: "updated", name: data.originalName, sku: data.sku, id: existing.id, shouldPopulateImages };
  }

  const createPatch = { ...rawSheetPatch(sheetFields), ...identityPatch(sheetFields) };
  if (sheetFields.description) {
    createPatch["Principais informações do produto"] = sheetFields.description;
  }
  const created = await prisma.productReview.create({
    data: {
      ...shared,
      cost: data.costProvided ? data.cost ?? null : null,
      rowId: `bling-${blingProductId}`,
      status: "pending_review",
      projectId,
      rawSpreadsheetData: Object.keys(createPatch).length ? toJsonString(createPatch) : null
    }
  });
  return { action: "created", name: data.originalName, sku: data.sku, id: created.id, shouldPopulateImages: true };
}

async function invalidateApprovalsWithDifferentCost(
  database: Pick<Prisma.TransactionClient, "marketplacePriceApproval">,
  productReviewId: string,
  costCents: number | null
): Promise<void> {
  const approvals = await database.marketplacePriceApproval.findMany({
    where: { productReviewId, status: "approved" },
    select: {
      id: true,
      inputHash: true,
      calculationSnapshot: true,
      updatedAt: true
    }
  });
  for (const approval of approvals) {
    const snapshot = fromJsonString<{ costCents?: unknown }>(
      approval.calculationSnapshot,
      {}
    );
    if (snapshot.costCents === costCents) continue;
    await database.marketplacePriceApproval.updateMany({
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
  }
}

// Baixa a foto do Bling (URL assinada, curta duracao) e re-hospeda no nosso
// Storage - nunca persistimos a URL crua do Bling, ela expira em dias.
async function rehostReviewImage(projectId: string, productReviewId: string, link: string): Promise<string | null> {
  const fetched = await fetchImageBytes(link);
  if (!fetched) return null;
  const path = `${projectId}/${productReviewId}/bling.${fetched.ext}`;
  const up = await uploadImage(path, fetched.bytes, fetched.contentType);
  return up.publicUrl;
}

// Se o produto ainda nao tem referencia de IA propria, baixa a foto do
// Bling e grava como referencia (mesmo contrato de
// app/api/products/[id]/ai-reference-images) - a IA gera as 4 fotos
// normalmente usando essa como base (por isso so 1 foto, do produto/
// variacao). Falha aqui vira log, nunca erro de importacao (o produto
// ja foi salvo).
async function importReviewImage(
  projectId: string,
  result: ImportItemResult,
  imageLink: string | undefined,
  productName: string
): Promise<boolean> {
  if (!result.shouldPopulateImages || !imageLink) return false;
  try {
    const publicUrl = await rehostReviewImage(projectId, result.id, imageLink);
    if (!publicUrl) return false;
    await prisma.productReview.update({
      where: { id: result.id },
      data: {
        aiReferenceImages: toJsonString([publicUrl]),
        aiReferenceSource: "own",
        imageArtDirection: null,
        imageArtDirectionAt: null
      }
    });
    return true;
  } catch (error) {
    console.error(`[bling-import] falha ao importar foto de ${productName}:`, error instanceof Error ? error.message : error);
    return false;
  }
}

// A midia de uma variacao NAO vem embutida em detail.variacoes do pai -
// confirmado contra uma conta real, so aparece consultando GET /produtos/{id}
// direto no id da propria variacao. Por isso este e um fetch A MAIS (so
// disparado quando ainda falta referencia, via shouldPopulateImages, pra nao
// gastar chamada a toa). Falha na busca do detalhe tambem vira log, nunca
// erro de importacao (mesma filosofia de importReviewImage).
async function importVariationReviewImage(
  projectId: string,
  result: ImportItemResult,
  variationBlingId: string,
  productName: string
): Promise<boolean> {
  if (!result.shouldPopulateImages) return false;
  let detail: BlingProductDetail | null;
  try {
    detail = await getBlingProductDetail(Number(variationBlingId), projectId);
  } catch (error) {
    console.error(`[bling-import] falha ao buscar detalhe da variacao de ${productName}:`, error instanceof Error ? error.message : error);
    return false;
  }
  return importReviewImage(projectId, result, firstImageLink(detail?.midia), productName);
}

export interface ImportSummary {
  created: number;
  updated: number;
  products: { created: number; updated: number };
  variations: { created: number; updated: number };
  skipped: number;
  imagesImported: number;
  errors: Array<{ name: string; error: string }>;
  // Conta cliente: itens do Bling que nao entraram porque o teto de cadastros
  // do plano acabou (0 quando nao ha teto ou quando coube tudo).
  notImported: number;
  limitMessage?: string;
  // Codigos colados no filtro que nao bateram com nenhum produto pai/simples
  // da conta Bling. Vazio quando o filtro nao esta ativo ou quando todos bateram.
  notFoundCodes: string[];
}

export interface ImportOptions {
  // Teto de ProductReview NOVOS neste import (conta cliente: importAvailable).
  // undefined/null = sem teto (projeto interno).
  maxNewProducts?: number | null;
  // Lista de codigos/SKUs pra importar so esses produtos pai/simples (com
  // variacoes incluidas automaticamente, ja que vem embutidas no detalhe do
  // pai). undefined/null/vazio = importa a conta inteira (comportamento atual).
  codes?: string[] | null;
}

// Mapa "codigo normalizado (maiusculo, sem espaco nas pontas)" -> "codigo
// original digitado" - preserva a grafia original pra reportar em
// notFoundCodes, mas compara sem diferenciar maiusculas/minusculas.
function normalizeCodesFilter(codes: string[] | null | undefined): Map<string, string> | null {
  if (!codes || !codes.length) return null;
  const map = new Map<string, string>();
  for (const raw of codes) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) continue;
    map.set(trimmed.toUpperCase(), trimmed);
  }
  return map.size ? map : null;
}

// Importa os produtos do Bling do projeto para ProductReview. Continua
// mesmo se um item falhar (erro vai pro resumo); produto sem codigo/SKU e
// pulado (mesma exigencia do export - ver lib/bling-api-export.ts). Com
// maxNewProducts, para de CRIAR ao atingir o teto (updates nao gastam teto,
// pois nao criam reserva nova) e reporta quantos ficaram de fora.
export async function importBlingProducts(projectId: string, options: ImportOptions = {}): Promise<ImportSummary> {
  const summary: ImportSummary = {
    created: 0,
    updated: 0,
    products: { created: 0, updated: 0 },
    variations: { created: 0, updated: 0 },
    skipped: 0,
    imagesImported: 0,
    errors: [],
    notImported: 0,
    notFoundCodes: []
  };
  const maxNew = typeof options.maxNewProducts === "number" && Number.isFinite(options.maxNewProducts)
    ? Math.max(0, Math.trunc(options.maxNewProducts))
    : null;
  const atLimit = () => maxNew !== null && summary.created >= maxNew;
  // Variacoes listadas soltas (idProdutoPai preenchido) ja sao tratadas via
  // mapped.variations dentro do processamento do proprio pai - sem este
  // filtro elas seriam reprocessadas aqui como se fossem produtos novos,
  // sobrescrevendo o relationType de volta pra "simple".
  let products = (await listBlingProducts(projectId)).filter((item) => !item.idProdutoPai);

  const codesFilter = normalizeCodesFilter(options.codes);
  if (codesFilter) {
    const matchedKeys = new Set<string>();
    products = products.filter((item) => {
      if (!item.codigo) return false;
      const key = item.codigo.trim().toUpperCase();
      if (!codesFilter.has(key)) return false;
      matchedKeys.add(key);
      return true;
    });
    summary.notFoundCodes = [...codesFilter.entries()]
      .filter(([key]) => !matchedKeys.has(key))
      .map(([, original]) => original);
  }

  for (const [index, item] of products.entries()) {
    if (atLimit()) {
      summary.notImported += products.length - index;
      break;
    }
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
      if (await importReviewImage(projectId, parentResult, mapped.imageLink, mapped.originalName)) {
        summary.imagesImported += 1;
      }

      for (const variation of mapped.variations) {
        if (atLimit()) {
          summary.notImported += 1;
          continue;
        }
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
        if (await importVariationReviewImage(projectId, childResult, variation.blingProductId, childResult.name)) {
          summary.imagesImported += 1;
        }
      }
    } catch (error) {
      summary.errors.push({ name: item.nome || item.codigo || String(item.id), error: error instanceof Error ? error.message : "Falha desconhecida." });
    }
  }

  if (maxNew !== null && summary.notImported > 0) {
    summary.limitMessage = `Importação parada no limite do plano: ${maxNew} cadastro(s) disponível(is). ${summary.notImported} produto(s) do Bling ficaram de fora — finalize os que estão em andamento ou adquira mais cadastros para importar o restante.`;
  }
  return summary;
}
