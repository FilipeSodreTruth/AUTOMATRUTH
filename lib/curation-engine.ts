import { candidatesFromPayload, productDataFromPayload } from "@/lib/ml-import";
import { normalizeRelationType } from "@/lib/relation-type";
import { SHEET_ID_COLUMN, SHEET_PARENT_SKU_COLUMN, SHEET_BLING_ATTRIBUTES_COLUMN } from "@/lib/spreadsheet";

type AnyRecord = Record<string, any>;

function firstFilled(...values: unknown[]): string | null {
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (text) return text;
  }
  return null;
}

export type SpreadsheetNormalizationOptions = { preserveSkus?: boolean; decimalNumbers?: boolean };

export function normalizeSpreadsheetRow(row: AnyRecord, index = 0, options: SpreadsheetNormalizationOptions = {}) {
  const normalizeSku = options.preserveSkus ? (value: unknown) => String(value ?? "").trim() : stripHyphens;
  const sku = normalizeSku(row.Codigo ?? row["Código SKU"] ?? row.SKU ?? "");
  const name = String(row.Nome ?? row["Nome do Produto"] ?? row.NomeOriginal ?? "").trim();
  const productLink = String(row.LinkAnuncio ?? row["Link do Anuncio"] ?? row.product_link ?? "").trim();
  const ids = extractMlIds(productLink);
  const sheetLine = Number(row.LinhaPlanilha);
  const lineNumber = Number.isFinite(sheetLine) && sheetLine > 0 ? sheetLine : index + 2;
  const fallbackRowId = `row_${lineNumber}_${sku || "semcodigo"}`;

  return {
    ...(Object.prototype.hasOwnProperty.call(row, SHEET_BLING_ATTRIBUTES_COLUMN) || Object.prototype.hasOwnProperty.call(row, "BlingVariationAttributes")
      ? { BlingVariationAttributes: String(row.BlingVariationAttributes ?? row[SHEET_BLING_ATTRIBUTES_COLUMN] ?? "").trim() } : {}),
    // Identidade vinda da planilha (coluna "ID" do CSV exportado): sem ela o
    // rowId cai no fallback derivado de linha+SKU, e trocar o SKU pela planilha
    // criava um produto NOVO em vez de atualizar o existente.
    RowId: firstFilled(row.RowId, row.row_id, row.ID, row[SHEET_ID_COLUMN]) ?? fallbackRowId,
    LinhaPlanilha: row.LinhaPlanilha ?? lineNumber,
    Codigo: sku,
    Nome: name,
    NomeOriginal: row.NomeOriginal ?? name,
    TipoProduto: row.TipoProduto ?? row["Tipo de Produto"] ?? "",
    Unidade: row.Unidade ?? "Un",
    Preço: formatPrice(row.Preço ?? row["Preço"] ?? row.price ?? "", options.decimalNumbers),
    Custo: String(row.Custo ?? row.custo ?? row["Custo (R$)"] ?? ""),
    Fornecedor: row.Fornecedor ?? "Não definido",
    Largura: row.Largura ?? row["Largura do Produto Embalado(cm)"] ?? "",
    Altura: row.Altura ?? row["Altura do Produto Embalado(cm)"] ?? "",
    Profundidade: row.Profundidade ?? row["Profundidade do produto Embalado(cm)"] ?? "",
    Estoque: row.Estoque ?? row["Estoque"] ?? "1",
    NCM: row.NCM ?? "",
    GTIN: String(row.GTIN ?? row["GTIN/EAN (Código de Barras)"] ?? "").replace(/\D/g, ""),
    Produção: row.Produção ?? "Própria",
    Situacao: row.Situacao ?? "Ativo",
    PesoLiquido: formatWeight(row.PesoLiquido ?? row["Peso líquido (Kg)"] ?? ""),
    PesoBruto: formatWeight(row.PesoBruto ?? row["Peso bruto (Kg)"] ?? ""),
    Marca: row.Marca ?? row["Marca do produto"] ?? "",
    TipoProducao: row.TipoProducao ?? "Próprio",
    Condicao: row.Condicao ?? "Novo",
    UnidadeMedida: row.UnidadeMedida ?? "Centímetro",
    DescricaoCliente: row.DescricaoCliente ?? row["Principais informações do produto"] ?? "",
    LinkAnuncio: productLink,
    Grupo: row.Grupo ?? "",
    // Tag por produto (opcional): se a planilha trouxer a coluna, preserva para o
    // export do Bling sobrescrever o padrao do projeto.
    GrupoTags: row.GrupoTags ?? row["Grupo de Tags/Tags"] ?? row.Tags ?? "",
    PaisOrigem: row.PaisOrigem ?? row.Pais ?? row.País ?? "",
    RegiaoOrigem: row.RegiaoOrigem ?? row.Região ?? row.Regiao ?? "",
    Familia: row.Familia ?? row.Família ?? "",
    Uva: row.Uva ?? "",
    TipoEmbalagem: row.TipoEmbalagem ?? row.Embalagem ?? "",
    CodigoPai: row[SHEET_PARENT_SKU_COLUMN] ?? row.CodigoPai ?? row.ParentSku ?? row["Código Pai"] ?? "",
    // ParentSku usa a mesma normalizacao do Codigo para casar nas buscas
    // de "variacoes deste pai" (ProductReview.parentSku == pai.sku).
    ParentSku: normalizeSku(row[SHEET_PARENT_SKU_COLUMN] ?? row.CodigoPai ?? row.ParentSku ?? row["Código Pai"] ?? ""),
    RelationType: relationTypeFromRow(row),
    StatusRelacao: row.StatusRelacao ?? "",
    GrupoPai: row.GrupoPai ?? "",
    site_id: row.site_id ?? "MLB",
    query: name,
    product_link: productLink,
    gtin: String(row.GTIN ?? row["GTIN/EAN (Código de Barras)"] ?? "").replace(/\D/g, ""),
    ...ids
  };
}

export function buildMlLookupRequest(row: AnyRecord, options: SpreadsheetNormalizationOptions = {}) {
  const normalized = normalizeSpreadsheetRow(row, 0, options);
  const route = defineMlRoute(normalized);
  // Catalogo (/p/MLB...) -> products/{id}. Produto universal (/up/MLBU...) -> NAO
  // e catalogo: o endpoint certo e user-products/{id} (products/{MLBU} dava 404).
  const catalogLinkId = normalized.extracted_product_id;
  const universalLinkId = normalized.extracted_universal_product_id;
  return {
    action: "ml_lookup",
    route,
    input: normalized,
    requests: {
      categoryDiscovery: {
        method: "GET",
        url: `https://api.mercadolibre.com/sites/${normalized.site_id}/domain_discovery/search`,
        query: { q: normalized.query, limit: 5 }
      },
      productByGtin: normalized.gtin
        ? {
            method: "GET",
            url: "https://api.mercadolibre.com/products/search",
            query: { status: "active", site_id: normalized.site_id, product_identifier: normalized.gtin }
          }
        : null,
      productByName: normalized.query
        ? {
            method: "GET",
            url: "https://api.mercadolibre.com/products/search",
            query: { status: "active", site_id: normalized.site_id, q: normalized.query }
          }
        : null,
      productByLink: catalogLinkId
        ? { method: "GET", url: `https://api.mercadolibre.com/products/${catalogLinkId}` }
        : null,
      // Produto universal do link (/up/MLBU...): user-products tem nome/foto e o
      // catalog_product_id (o produto de catalogo real, com concorrentes/preco).
      userProductByLink: universalLinkId
        ? { method: "GET", url: `https://api.mercadolibre.com/user-products/${universalLinkId}` }
        : null,
      // items/{id} de anuncio de outro vendedor da 403; so tenta quando o link e
      // SO de item (nao tem catalogo nem universal pra resolver melhor).
      itemByLink:
        normalized.extracted_item_id && !normalized.gtin && !normalized.extracted_product_id && !normalized.extracted_universal_product_id
          ? { method: "GET", url: `https://api.mercadolibre.com/items/${normalized.extracted_item_id}` }
          : null,
      itemDescriptionByLink: normalized.extracted_item_id
        ? { method: "GET", url: `https://api.mercadolibre.com/items/${normalized.extracted_item_id}/description` }
        : null
    }
  };
}

export function resolveMlLookupToImportPayload(input: AnyRecord, ml: AnyRecord, options: SpreadsheetNormalizationOptions = {}) {
  const normalized = normalizeSpreadsheetRow(input, 0, options);
  const isVariation = normalized.RelationType === "variation";
  const category = firstArrayItem(ml.categoryDiscovery?.body ?? ml.categoryDiscovery ?? ml.categoria_prevista);
  const productByLink = responseBody(ml.productByLink ?? ml.produto_do_link);
  const userProductByLink = responseBody(ml.userProductByLink ?? ml.user_produto_do_link);
  const userProductCandidate = userProductToCandidate(userProductByLink);
  const itemByLink = responseBody(ml.itemByLink ?? ml.item_do_link);
  const itemDescriptionByLink = responseBody(ml.itemDescriptionByLink ?? ml.descricao_do_item ?? ml.descricao_do_link);
  const gtinResults = arrayResults(responseBody(ml.productByGtin ?? ml.busca_produto_por_gtin));
  const nameResults = arrayResults(responseBody(ml.productByName ?? ml.busca_produto_por_nome));

  const candidates = [
    ...asCandidateList("produto_do_link", productByLink, normalized, category),
    ...(userProductCandidate ? [scoreCandidate(userProductCandidate, normalized, category, "produto_do_link")] : []),
    ...asCandidateList("item_do_link", itemByLink, normalized, category),
    ...gtinResults.map((item) => scoreCandidate(item, normalized, category, "busca_produto_por_gtin")),
    ...nameResults.map((item) => scoreCandidate(item, normalized, category, "busca_produto_por_nome"))
  ].sort((a, b) => Number(b.score || 0) - Number(a.score || 0));

  const chosen = candidates[0];
  const score = Number(chosen?.score || 0);
  const confidence = isVariation ? "sem_lookup" : confidenceFromScore(score, chosen?.conflicts);
  const useTechnical = confidence === "alta" ? "sim" : confidence === "media" ? "parcial" : "nao";

  return {
    row_id: normalized.RowId,
    input: {
      row_id: normalized.RowId,
      site_id: normalized.site_id,
      nome_produto: normalized.Nome,
      gtin: normalized.GTIN,
      product_link: normalized.LinkAnuncio
    },
    dados_planilha: normalized,
    link_parse: {
      detected_link_type: normalized.detected_link_type,
      extracted_product_id: normalized.extracted_product_id,
      extracted_universal_product_id: normalized.extracted_universal_product_id,
      extracted_item_id: normalized.extracted_item_id
    },
    categoria_prevista: {
      category_id: category?.category_id ?? "",
      category_name: category?.category_name ?? "",
      domain_id: category?.domain_id ?? "",
      domain_name: category?.domain_name ?? ""
    },
    produto_catalogo: chosen?.sourceType === "busca_produto_por_gtin" || chosen?.sourceType === "busca_produto_por_nome" ? chosen : {},
    produto_do_link: productByLink?.id
      ? scoreCandidate(productByLink, normalized, category, "produto_do_link")
      : userProductCandidate
        ? scoreCandidate(userProductCandidate, normalized, category, "produto_do_link")
        : {},
    item_do_link: itemByLink?.id ? scoreCandidate(itemByLink, normalized, category, "item_do_link") : {},
    descricao_do_link:
      extractDescriptionText(itemDescriptionByLink) || extractCatalogShortDescription(productByLink) || extractCatalogShortDescription(userProductByLink),
    busca_produto_por_gtin: gtinResults.map((item) => scoreCandidate(item, normalized, category, "busca_produto_por_gtin")).slice(0, 5),
    busca_produto_por_nome: nameResults.map((item) => scoreCandidate(item, normalized, category, "busca_produto_por_nome")).slice(0, 5),
    score_escolhido: score,
    nivel_confianca: confidence,
    usar_tecnico_ml: useTechnical,
    usar_perguntas_ml: Boolean(normalized.extracted_item_id) && confidence !== "baixa",
    flags_escolhidas: chosen?.flags ?? [],
    link_validation: {
      checked: Boolean(productByLink?.id || itemByLink?.id),
      compatible: confidence !== "baixa",
      level: confidence,
      score,
      matches: chosen?.matches ?? [],
      conflicts: chosen?.conflicts ?? [],
      warnings: chosen?.warnings ?? []
    },
    sugestao_operacional: {
      usar_produto_catalogo_para_titulo_e_ficha: useTechnical === "sim",
      usar_item_do_link_como_apoio_visual: Boolean(itemByLink?.id || productByLink?.id),
      usar_perguntas_ml: Boolean(normalized.extracted_item_id) && confidence !== "baixa",
      observacao: operationalRecommendation(confidence)
    },
    raw_ml_lookup: ml
  };
}

export function buildPersistenceFromResolvedPayload(payload: AnyRecord) {
  return {
    productData: productDataFromPayload(payload),
    candidates: candidatesFromPayload(payload)
  };
}

function defineMlRoute(row: AnyRecord) {
  if (row.extracted_product_id) return "produto_link";
  if (row.extracted_universal_product_id) return "produto_link";
  if (row.extracted_universal_product_id && row.gtin) return "gtin";
  if (row.gtin) return "gtin";
  if (row.extracted_item_id) return "item_link";
  if (row.query) return "nome";
  return "sem_rota";
}

function scoreCandidate(candidate: AnyRecord, row: AnyRecord, category: AnyRecord, sourceType: string) {
  const attrs = Array.isArray(candidate.attributes) ? candidate.attributes : [];
  const title = candidate.name ?? candidate.title ?? "";
  const planName = row.Nome ?? row.query ?? "";
  const planBrand = norm(row.Marca);
  const planGtin = digits(row.GTIN ?? row.gtin);
  const candidateBrand = norm(getAttr(attrs, "BRAND") ?? candidate.brand);
  const candidateGtin = digits(getAttr(attrs, "GTIN") ?? getAttr(attrs, "EAN") ?? candidate.gtin);
  const tokenScore = similarityScore(planName, title);
  let score = Math.round(tokenScore * 45);
  const matches: string[] = [];
  const conflicts: string[] = [];
  const warnings: string[] = [];
  const flags: string[] = [sourceType];

  if (category?.domain_id && candidate.domain_id === category.domain_id) {
    score += 25;
    matches.push("domain_match");
  }
  if (planGtin && candidateGtin) {
    if (planGtin === candidateGtin) {
      score += 100;
      matches.push("gtin_match");
      flags.push("gtin_exact");
    } else {
      score -= 90;
      conflicts.push("gtin_conflitante");
    }
  }
  if (planBrand && candidateBrand) {
    if (planBrand === candidateBrand || planBrand.includes(candidateBrand) || candidateBrand.includes(planBrand)) {
      score += 35;
      matches.push("marca_match");
    } else {
      score -= 45;
      conflicts.push("marca_conflitante");
    }
  }
  if (tokenScore < 0.25) warnings.push("nome_com_baixa_similaridade");

  return {
    ...candidate,
    sourceType,
    score,
    nivel_confianca: confidenceFromScore(score, conflicts),
    flags,
    matches,
    conflicts,
    warnings,
    category_id: candidate.category_id ?? category?.category_id,
    category_name: candidate.category_name ?? category?.category_name,
    domain_id: candidate.domain_id ?? category?.domain_id,
    domain_name: candidate.domain_name ?? category?.domain_name
  };
}

function asCandidateList(sourceType: string, value: AnyRecord, row: AnyRecord, category: AnyRecord) {
  if (!value || !value.id || value.error || Number(value.statusCode || value.status || 0) >= 400) return [];
  return [scoreCandidate(value, row, category, sourceType)];
}

// Adapta a resposta de /user-products/{id} (link /up/MLBU...) a um candidato:
// usa o catalog_product_id (produto de catalogo REAL, com concorrentes/preco)
// como id quando existe; senao fica com o proprio id do user-product (so nome/foto).
function userProductToCandidate(value: AnyRecord) {
  if (!value || !value.id || value.error || Number(value.statusCode || value.status || 0) >= 400) return null;
  const universalId = String(value.id); // MLBU... (antes de trocar pelo catalogo)
  return {
    ...value,
    id: value.catalog_product_id || value.id,
    catalog_product_id: value.catalog_product_id ?? null,
    // "Abrir no ML" deve abrir a pagina do produto, nao uma busca: usa o permalink
    // da resposta ou monta o /up/{MLBU} do proprio link informado.
    permalink: value.permalink || `https://www.mercadolivre.com.br/up/${universalId}`
  };
}

function extractMlIds(link: string) {
  const decoded = link ? decodeURIComponent(link) : "";
  let extracted_product_id = "";
  let extracted_universal_product_id = "";
  let extracted_item_id = "";
  let detected_link_type = "";
  const productMatch = decoded.match(/\/p\/([A-Z]{3}\d+)/i);
  if (productMatch) {
    extracted_product_id = productMatch[1].toUpperCase();
    detected_link_type = "catalog_product";
  }
  const universalMatch = decoded.match(/\/up\/([A-Z]{3,4}\d+)/i);
  if (universalMatch) {
    extracted_universal_product_id = universalMatch[1].toUpperCase();
    detected_link_type = "universal_product";
  }
  const itemMatch =
    decoded.match(/item_id[:=]([A-Z]{3}\d{8,})/i) ??
    decoded.match(/[?&#]wid=([A-Z]{3}\d{8,})/i) ??
    decoded.match(/\/([A-Z]{3})-(\d{8,})/i) ??
    decoded.match(/\b([A-Z]{3}\d{8,})\b/i);
  if (itemMatch) {
    extracted_item_id = itemMatch.length === 3 ? `${itemMatch[1]}${itemMatch[2]}`.toUpperCase() : itemMatch[1].toUpperCase();
    if (extracted_item_id !== extracted_product_id && extracted_item_id !== extracted_universal_product_id) {
      detected_link_type = extracted_product_id || extracted_universal_product_id ? "catalog_product_with_item" : "item";
    } else {
      extracted_item_id = "";
    }
  }
  return { extracted_product_id, extracted_universal_product_id, extracted_item_id, detected_link_type };
}

// Le a coluna de RELACAO. Nao ha mais fallback para TipoProduto sozinho: essa
// e a mesma coluna no template ("Tipo de Produto"), mas fora dele TipoProduto
// aparece como CATEGORIA - foi assim que "MOTOR"/"FREIO" viraram relationType.
// Valor invalido cai em "simple" porque o gate de verdade e a validacao da rota
// de importacao (lib/relation-type.ts, validarRelacoes), que recusa a planilha
// inteira; aqui nunca pode virar NULL, senao o produto some da fila
// (relationType: { not: "variation" } exclui NULL no Postgres).
function relationTypeFromRow(row: AnyRecord) {
  return normalizeRelationType(row.RelationType ?? row["Tipo de Produto"] ?? row.TipoProduto) ?? "simple";
}

function responseBody(value: any) {
  if (!value) return {};
  return value.body ?? value;
}

function extractDescriptionText(value: AnyRecord) {
  if (!value || value.error || Number(value.statusCode || value.status || 0) >= 400) return "";
  return String(value.plain_text ?? value.text ?? value.description ?? "").trim();
}

// Produto de catalogo nao tem descricao de anuncio, mas costuma ter short_description.
function extractCatalogShortDescription(value: AnyRecord) {
  if (!value || value.error || Number(value.statusCode || value.status || 0) >= 400) return "";
  return String(value.short_description?.content ?? "").trim();
}

function arrayResults(value: any): AnyRecord[] {
  if (Array.isArray(value?.results)) return value.results;
  if (Array.isArray(value)) return value;
  return [];
}

function firstArrayItem(value: any) {
  if (Array.isArray(value)) return value[0] ?? {};
  return value ?? {};
}

function confidenceFromScore(score: number, conflicts?: unknown[]) {
  if (Array.isArray(conflicts) && conflicts.length) return "baixa";
  if (score >= 85) return "alta";
  if (score >= 55) return "media";
  return "baixa";
}

function operationalRecommendation(confidence: string) {
  if (confidence === "alta") return "Produto com confianca alta. Pode usar atributos tecnicos do ML apos aprovacao humana.";
  if (confidence === "media") return "Produto com confianca media. Use ML como apoio contextual ou parcial.";
  return "Produto sem prova forte de identidade. Nao usar atributos tecnicos do ML.";
}

function similarityScore(a: string, b: string) {
  const left = unique(tokenize(a));
  const right = unique(tokenize(b));
  if (!left.length || !right.length) return 0;
  return left.filter((token) => right.includes(token)).length / left.length;
}

function tokenize(value: string) {
  const stop = new Set(["de", "da", "do", "das", "dos", "com", "para", "produto", "novo", "original"]);
  return norm(value).replace(/[^a-z0-9\s.-]/g, " ").split(/\s+/).filter((token) => token.length >= 3 && !stop.has(token));
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function getAttr(attrs: AnyRecord[], id: string) {
  const found = attrs.find((attr) => String(attr.id ?? "").toUpperCase() === id);
  return found?.value_name ?? found?.value ?? "";
}

function norm(value: unknown) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function digits(value: unknown) {
  return String(value ?? "").replace(/\D/g, "");
}

function stripHyphens(value: unknown) {
  return String(value ?? "").replace(/-/g, "");
}

function formatWeight(value: unknown) {
  if (value === undefined || value === null || value === "") return "0,000";
  return String(value).replace(".", ",");
}

function formatPrice(value: unknown, decimalNumbers = false) {
  if (value === undefined || value === null || value === "") return "";
  const clean = String(value).replace(/R\$\s*/gi, "").trim();
  if (decimalNumbers) return clean.includes(",") ? clean.replace(/\./g, "") : clean.replace(".", ",");
  if (clean.includes(",")) return clean.replace(/\./g, "").replace(",", ".");
  if (/^\d+\.\d{1,2}$/.test(clean)) return clean;
  return clean.replace(/\./g, "");
}
