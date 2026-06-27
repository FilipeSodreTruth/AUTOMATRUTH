import { AiGeneration, MercadoLivreCandidate, ProductImage, ProductReview, ReviewDecision } from "@prisma/client";
import { normalizeDescriptionHtml } from "@/lib/ai-copy";
import { approvedImageLinks } from "@/lib/bling-api-export";
import { fromJsonString } from "@/lib/json";

export const BLING_COLUMNS = [
  "ID",
  "Código",
  "Descrição",
  "Unidade",
  "NCM",
  "Origem",
  "Preço",
  "Valor IPI fixo",
  "Observações",
  "Situação",
  "Estoque",
  "Preço de custo",
  "Cód. no fornecedor",
  "Fornecedor",
  "Localização",
  "Estoque máximo",
  "Estoque mínimo",
  "Peso líquido (Kg)",
  "Peso bruto (Kg)",
  "GTIN/EAN",
  "GTIN/EAN da Embalagem",
  "Largura do produto",
  "Altura do Produto",
  "Profundidade do produto",
  "Data Validade",
  "Descrição do Produto no Fornecedor",
  "Descrição Complementar",
  "Itens p/ caixa",
  "Produto Variação",
  "Tipo Produção",
  "Classe de enquadramento do IPI",
  "Código na Lista de Serviços",
  "Tipo do item",
  "Grupo de Tags/Tags",
  "Tributos",
  "Código Pai",
  "Código Integração",
  "Grupo de produtos",
  "Marca",
  "CEST",
  "Volumes",
  "Descrição Curta",
  "Cross-Docking",
  "URL Imagens Externas",
  "Link Externo",
  "Meses Garantia no Fornecedor",
  "Clonar dados do pai",
  "Condição do Produto",
  "Frete Grátis",
  "Número FCI",
  "Vídeo",
  "Departamento",
  "Unidade de Medida",
  "Preço de Compra",
  "Valor base ICMS ST para retenção",
  "Valor ICMS ST para retenção",
  "Valor ICMS próprio do substituto",
  "Categoria do produto",
  "Informações Adicionais"
];

// Tag padrao quando o projeto nao define uma.
export const DEFAULT_BLING_TAG = "Truth Commerce";

// Valor da coluna "Grupo de Tags/Tags" do Bling. Se a planilha do produto ja traz
// o valor (coluna "Grupo de Tags/Tags"/GrupoTags), usa como veio; senao formata
// "Grupo: <tag>" (tag do projeto, ou o padrao Truth Commerce).
export function blingTagCell(sheet: Record<string, any>, tag?: string) {
  const fromSheet = String(sheet["Grupo de Tags/Tags"] ?? sheet.GrupoTags ?? "").trim();
  if (fromSheet) return fromSheet;
  const value = String(tag ?? "").trim() || DEFAULT_BLING_TAG;
  return `Grupo: ${value}`;
}

type ExportProduct = ProductReview & {
  aiGenerations: AiGeneration[];
  decisions: ReviewDecision[];
  candidates: MercadoLivreCandidate[];
  images?: ProductImage[];
};

export function buildBlingCsv(products: ExportProduct[], tag?: string) {
  // Variacao herda do ultimo pai acima na lista: preco (quando vazio) e o
  // nome, usado para derivar o atributo da variacao por diferenca.
  let parentPrice: unknown = "";
  let parentName = "";
  let parentClone = false;
  const rows = products.map((product) => {
    if (product.relationType !== "variation") {
      const sheet = fromJsonString<Record<string, any>>(product.rawSpreadsheetData, {});
      parentPrice = product.price ?? sheet.Pre\u00E7o ?? sheet["Pre\u00E7o"] ?? "";
      parentName = product.originalName ?? "";
      parentClone = Boolean(product.cloneParentData);
    }
    return buildBlingRow(product, parentPrice, parentName, parentClone, tag);
  });
  const lines = [BLING_COLUMNS, ...rows].map((row) => row.map(csvCell).join(";"));
  return `\uFEFF${lines.join("\n")}`;
}

export function buildBlingRow(product: ExportProduct, parentPrice: unknown = "", parentName = "", parentClone = false, tag?: string) {
  const sheet = fromJsonString<Record<string, any>>(product.rawSpreadsheetData, {});
  const ai = product.aiGenerations[0];
  const decision = product.decisions[0];
  const relationType = product.relationType || sheet.RelationType || "";
  const isVariation = relationType === "variation";
  // Produto PULADO (status ignored_ml, sem titulo/descricao) vai marcado p/ revisao:
  // prefixo REVISAR no nome + descricao placeholder. Variacao nao recebe (a coluna
  // Descricao dela e o atributo). Produto so-sem-IA baixado normal sai com nome limpo.
  const needsReview = !ai?.titleSeo && !isVariation && product.status === "ignored_ml";
  const title = needsReview ? `REVISAR - ${product.originalName || "Produto"}` : ai?.titleSeo || product.originalName;
  const REVIEW_TEXT = "REVISAR: produto enviado sem titulo e descricao definidos. Preencher antes de publicar.";
  const description = ai?.descriptionHtml ? normalizeDescriptionHtml(ai.descriptionHtml) : needsReview ? REVIEW_TEXT : "";

  const row: Record<string, string> = {
    ID: "",
    "Código": product.sku || sheet.Codigo || sheet["Código SKU"] || "",
    // Variacao no Bling: a Descrição deve conter apenas atributos no formato
    // "Atributo:Valor;Atributo2:Valor2". Se o nome ja vem nesse formato
    // (ex. "Cor:Preto;Tamanho:P"), passa direto. Se for um nome comum,
    // usa "Modelo:" com a parte do nome que difere do pai (ex. pai
    // "...Mola - Branca" e variacao "...Mola - Vermelha" -> "Modelo:Vermelha"),
    // ou o nome inteiro quando nao ha prefixo comum util.
    "Descrição": isVariation
      ? isAttributeFormat(product.originalName)
        ? product.originalName.trim()
        : `Modelo:${variationAttributeValue(nameDiffFromParent(product.originalName, parentName))}`
      : title,
    Unidade: "UN", // regra do cliente: sempre UN
    NCM: product.ncm || sheet.NCM || "",
    Origem: "",
    "Preço": formatBrazilianPrice(
      firstFilled(product.price, sheet.Preço, sheet["Preço"]) ?? (isVariation ? parentPrice : "")
    ),
    "Valor IPI fixo": "",
    "Observações": "",
    Situação: sheet.Situacao || "Ativo",
    Estoque: String(product.stock ?? sheet.Estoque ?? ""),
    "Preço de custo": "",
    "Cód. no fornecedor": sheet.Fornecedor || "Não definido",
    Fornecedor: "",
    Localização: "",
    "Estoque máximo": "",
    "Estoque mínimo": "",
    "Peso líquido (Kg)": numericOnly(sheet.PesoLiquido || sheet["Peso líquido (Kg)"] || ""),
    "Peso bruto (Kg)": numericOnly(sheet.PesoBruto || sheet["Peso bruto (Kg)"] || ""),
    "GTIN/EAN": product.gtin || sheet.GTIN || sheet["GTIN/EAN (Código de Barras)"] || "",
    "GTIN/EAN da Embalagem": "",
    "Largura do produto": numericOnly(sheet.Largura || sheet["Largura do Produto Embalado(cm)"] || ""),
    "Altura do Produto": numericOnly(sheet.Altura || sheet["Altura do Produto Embalado(cm)"] || ""),
    "Profundidade do produto": numericOnly(sheet.Profundidade || sheet["Profundidade do produto Embalado(cm)"] || ""),
    "Data Validade": "",
    "Descrição do Produto no Fornecedor": sheet.DescricaoCliente || sheet["Principais informações do produto"] || "",
    // Variacao SEM clonar o pai usa a PROPRIA descricao gerada; clonando, herda do pai (vazio).
    "Descrição Complementar": isVariation ? (parentClone ? "" : description) : description,
    "Itens p/ caixa": "",
    "Produto Variação": isVariation ? "Sim" : "Não",
    "Tipo Produção": sheet.Produção || "Própria",
    "Classe de enquadramento do IPI": "",
    "Código na Lista de Serviços": "",
    "Tipo do item": "",
    // Tag/grupo do produto (variacao herda do pai no Bling -> deixa em branco).
    "Grupo de Tags/Tags": isVariation ? "" : blingTagCell(sheet, tag),
    Tributos: "",
    "Código Pai": sheet.CodigoPai || "",
    "Código Integração": "",
    "Grupo de produtos": sheet.Grupo || sheet["Tipo de Produto"] || "",
    Marca: product.brand || sheet.Marca || sheet["Marca do produto"] || "",
    CEST: "",
    Volumes: "",
    "Descrição Curta": isVariation ? (parentClone ? "" : description) : description,
    "Cross-Docking": "",
    // Fotos do produto (Supabase) separadas por BARRA VERTICAL "|" (separador do
    // Bling; virgula NAO funciona). Prioriza fotos proprias ("Ja tenho minhas
    // fotos"); senao, as aprovadas da IA. Variacao nao tem imagem propria.
    "URL Imagens Externas": isVariation
      ? ""
      : (fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim()).length
          ? fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim())
          : approvedImageLinks(product.images ?? [])
        ).join("|"),
    "Link Externo": "",
    "Meses Garantia no Fornecedor": "",
    // Variacao: herda do toggle do PAI (definido no dashboard). Padrao "Não"
    // (cada variacao usa o proprio preco/GTIN/peso); "Sim" clona os dados do pai.
    "Clonar dados do pai": isVariation ? (parentClone ? "Sim" : "Não") : "",
    "Condição do Produto": sheet.Condicao || "Novo",
    "Frete Grátis": "",
    "Número FCI": "",
    Vídeo: "",
    Departamento: "",
    "Unidade de Medida": sheet.UnidadeMedida || "Centímetro",
    "Preço de Compra": "",
    "Valor base ICMS ST para retenção": "",
    "Valor ICMS ST para retenção": "",
    "Valor ICMS próprio do substituto": "",
    "Categoria do produto": "", // regra do cliente: nunca preencher categoria no Bling
    "Informações Adicionais": ""
  };

  return BLING_COLUMNS.map((column) => row[column] ?? "");
}

// Nome ja esta no formato de atributos do Bling? Ex.: "Cor:Preto;Tamanho:P".
// Chave curta (ate 20 caracteres) seguida de ":" e valor, pares separados por ";".
function isAttributeFormat(value: unknown) {
  return /^[^:;]{1,20}:[^:;]+(;[^:;]{1,20}:[^:;]+)*$/.test(String(value ?? "").trim());
}

// Parte do nome da variacao que difere do nome do pai. So usa a diferenca
// quando o prefixo comum e relevante (>= 60% do nome do pai); caso contrario
// devolve o nome inteiro.
function nameDiffFromParent(name: unknown, parentName: string) {
  const variation = String(name ?? "").trim();
  const parent = String(parentName ?? "").trim();
  if (!variation || !parent) return variation;
  let index = 0;
  while (index < variation.length && index < parent.length && variation[index].toLowerCase() === parent[index].toLowerCase()) index++;
  if (index < parent.length * 0.6) return variation;
  const diff = variation.slice(index).replace(/^[\s\-–—:;,.]+/, "").trim();
  return diff || variation;
}

function firstFilled(...values: unknown[]) {
  for (const value of values) {
    if (value !== null && value !== undefined && String(value).trim() !== "") return value;
  }
  return null;
}

// Valor de atributo de variacao nao pode conter ":" nem ";" (separadores do
// formato do Bling) - troca por "-" e normaliza espacos.
function variationAttributeValue(name: unknown) {
  return String(name ?? "")
    .replace(/[:;]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

// Pesos e medidas no Bling devem ser apenas numero: remove unidades como
// "kg", "g", "cm" e qualquer outra letra ("0,750 kg" -> "0,750").
function numericOnly(value: unknown) {
  return String(value ?? "").replace(/[^\d.,-]/g, "").trim();
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  if (/[;"\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function formatBrazilianPrice(value: unknown) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") return value.toFixed(2).replace(".", ",");
  return String(value).replace(".", ",");
}
