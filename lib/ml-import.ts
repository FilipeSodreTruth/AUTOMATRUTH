import { Prisma } from "@prisma/client";
import { toHttps } from "@/lib/candidate-media";
import { toJsonString } from "@/lib/json";
import { normalizeRelationType } from "@/lib/relation-type";
import { asArray, normalizeName, parseBrazilianNumber, parseInteger } from "@/lib/utils";

type ImportPayload = Record<string, any>;

export function productDataFromPayload(payload: ImportPayload): Prisma.ProductReviewCreateInput {
  const sheet = payload.dados_planilha ?? {};
  const originalName = String(sheet.Nome ?? sheet.nome ?? payload.nome ?? "Produto sem nome");
  // Normaliza em vez de copiar a celula crua - era por aqui que entrava
  // "Variacao" com acento quebrado, que nenhuma regra do app reconhece.
  // Invalido vira "simple" (nunca NULL: NULL some dos filtros not:"variation").
  const relationType = normalizeRelationType(sheet.RelationType ?? sheet.relationType ?? sheet["Tipo de Produto"]) ?? "simple";
  return {
    rowId: String(payload.row_id ?? payload.rowId ?? payload.input?.row_id ?? sheet.RowId ?? crypto.randomUUID()),
    sku: nullableString(sheet.Codigo ?? sheet.SKU ?? sheet.sku),
    originalName,
    normalizedName: normalizeName(originalName),
    gtin: nullableString(sheet.GTIN ?? sheet.gtin),
    brand: nullableString(sheet.Marca ?? sheet.brand),
    price: parseBrazilianNumber(sheet.Preco ?? sheet["Preço"] ?? sheet.price),
    cost: parseBrazilianNumber(sheet.Custo ?? sheet.custo),
    stock: parseInteger(sheet.Estoque ?? sheet.stock),
    ncm: nullableString(sheet.NCM ?? sheet.ncm),
    productType: nullableString(sheet.ProductType ?? sheet.TipoProduto),
    relationType,
    parentSku: nullableString(sheet.ParentSku ?? sheet.parentSku),
    rawSpreadsheetData: toJsonString(sheet),
    linkParse: toJsonString(payload.link_parse ?? {}),
    scoreChosen: parseInteger(payload.score_escolhido),
    confidenceLevel: nullableString(payload.nivel_confianca),
    status: relationType === "variation" ? "variation_no_ml" : "pending_review"
  };
}

export function candidatesFromPayload(payload: ImportPayload) {
  const predictedCategory = payload.categoria_prevista ?? {};
  const buckets: Array<[string, unknown[]]> = [
    ["produto_catalogo", asArray(payload.produto_catalogo)],
    ["item_do_link", asArray(payload.item_do_link)],
    ["produto_do_link", asArray(payload.produto_do_link)],
    ["busca_produto_por_nome", asArray(payload.busca_produto_por_nome)],
    ["busca_produto_por_gtin", asArray(payload.busca_produto_por_gtin)]
  ];

  return buckets.flatMap(([sourceType, values]) =>
    values
      .filter((value): value is Record<string, any> => !!value && typeof value === "object" && Object.keys(value).length > 0)
      .map((item) => ({
        sourceType,
        mlProductId: nullableString(item.product_id ?? item.catalog_product_id ?? (isItemSource(sourceType) ? null : item.id)),
        mlItemId: nullableString(item.item_id ?? item.mlItemId ?? (isItemSource(sourceType) ? item.id : null)),
        title: nullableString(item.title ?? item.name),
        name: nullableString(item.name),
        permalink: nullableString(item.permalink ?? item.link),
        imageUrl: toHttps(nullableString(item.secure_thumbnail ?? firstPictureUrl(item.pictures) ?? item.thumbnail ?? item.imageUrl ?? item.picture)) || null,
        categoryId: nullableString(item.category_id ?? item.categoryId ?? predictedCategory.category_id),
        categoryName: nullableString(item.category_name ?? item.categoryName ?? predictedCategory.category_name),
        domainId: nullableString(item.domain_id ?? item.domainId ?? predictedCategory.domain_id),
        domainName: nullableString(item.domain_name ?? item.domainName ?? predictedCategory.domain_name),
        brand: extractAttribute(item, "BRAND") ?? nullableString(item.brand),
        gtin: extractAttribute(item, "GTIN") ?? extractAttribute(item, "EAN") ?? nullableString(item.gtin),
        price: parseBrazilianNumber(item.price),
        attributes: toJsonString(item.attributes ?? []),
        pictures: toJsonString(item.pictures ?? []),
        score: parseInteger(item.score ?? item.compatibility_score ?? item.score_compatibilidade ?? payload.score_escolhido),
        confidenceLevel: nullableString(item.confidenceLevel ?? item.nivel_confianca ?? payload.nivel_confianca),
        flags: toJsonString(item.flags ?? []),
        warnings: toJsonString(item.warnings ?? []),
        conflicts: toJsonString(item.conflicts ?? []),
        matches: toJsonString(item.matches ?? []),
        rawData: toJsonString(item)
      }))
  );
}

function isItemSource(sourceType: string) {
  return sourceType === "item_do_link";
}

function firstPictureUrl(pictures: unknown) {
  if (!Array.isArray(pictures)) return null;
  const first = pictures[0];
  if (typeof first === "string") return first;
  if (!first || typeof first !== "object") return null;
  const picture = first as Record<string, unknown>;
  return nullableString(picture.secure_url ?? picture.url);
}

function extractAttribute(item: Record<string, any>, id: string) {
  const attrs = Array.isArray(item.attributes) ? item.attributes : [];
  const found = attrs.find((attr) => String(attr.id ?? attr.name ?? "").toUpperCase() === id);
  return nullableString(found?.value_name ?? found?.value);
}

function nullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const str = String(value).trim();
  return str ? str : null;
}
