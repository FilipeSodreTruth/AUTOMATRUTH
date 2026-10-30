import { descriptionHtmlForExport } from "@/lib/ai-copy";
import { fromJsonString } from "@/lib/json";
import {
  ExportProduct,
  comAvisoIlustrativo,
  firstFilled,
  productFacts,
  resolveImageLinks,
  variationAttribute
} from "@/lib/erp-export-shared";

export type { ExportProduct };

// Links enviados pelo endpoint de anexos, separados do contrato de produtos.
export type OlistVariationImages = { sku: string; links: string[] };

// Uma variacao no payload do Tiny v3. `grade` = pares chave/valor do atributo
// (ex.: Cor:Preto). Sem `nome`: no Tiny o atributo da variacao mora na grade.
export interface OlistVariationPayload {
  sku?: string;
  gtin?: string;
  precos?: { preco: number };
  estoque?: { inicial?: number };
  grade: Array<{ chave: string; valor: string }>;
}

export interface OlistProductPayload {
  // PEGADINHA do Tiny v3: `descricao` e o NOME do produto (nao a descricao longa).
  descricao: string;
  sku?: string;
  // "S" = simples, "V" = com variacoes.
  tipo: "S" | "V";
  unidade: "UN";
  gtin?: string;
  ncm?: string;
  precos?: { preco: number; precoPromocional?: number; precoCusto?: number };
  // Pesos vao DENTRO de dimensoes; "comprimento" equivale a "profundidade" do Bling.
  dimensoes?: { largura?: number; altura?: number; comprimento?: number; pesoLiquido?: number; pesoBruto?: number };
  // A descricao longa HTML fica AQUI (nao em `descricao`).
  descricaoComplementar?: string;
  seo?: { titulo?: string; descricao?: string; keywords?: string; linkVideo?: string; slug?: string };
  // externo:false = o Tiny BAIXA a imagem da URL e HOSPEDA internamente (igual ao Bling).
  anexos?: Array<{ url: string; externo: boolean }>;
  // Estoque INICIAL inline no create; no update o saldo vai por /estoque/{id}.
  estoque?: { inicial?: number; controlar?: boolean; sobEncomenda?: boolean; minimo?: number; maximo?: number };
  // Marca e POR ID (nao string): o chamador resolve o id via API e injeta aqui.
  marca?: { id: number };
  // No POST de tipo V, o pai declara as chaves usadas nas grades das variacoes.
  grade?: string[];
  variacoes?: OlistVariationPayload[];
  [key: string]: unknown;
}

// Converte o atributo "Chave:Valor" (ou "A:B;C:D") de variationAttribute na grade
// do Tiny [{ chave, valor }, ...]. Pares malformados sao ignorados; se nada sobrar,
// a string inteira vira um unico atributo "Modelo" (fallback). Exportada p/ teste.
export function gradeFromAttribute(attr: string): Array<{ chave: string; valor: string }> {
  const raw = String(attr ?? "").trim();
  const grade: Array<{ chave: string; valor: string }> = [];
  for (const part of raw.split(";")) {
    const idx = part.indexOf(":");
    if (idx < 0) continue;
    const chave = part.slice(0, idx).trim();
    const valor = part.slice(idx + 1).trim();
    if (chave && valor) grade.push({ chave, valor });
  }
  return grade.length ? grade : [{ chave: "Modelo", valor: raw }];
}

// Monta precos/dimensoes/gtin/ncm do produto (formato Tiny) a partir dos fatos
// neutros. `withDimensoes` fica false nas variacoes (que so levam precos/gtin).
function factsToOlist(product: ExportProduct, fallbackPrice: unknown, withDimensoes: boolean) {
  const facts = productFacts(product, fallbackPrice);
  const out: {
    precos?: { preco: number };
    gtin?: string;
    ncm?: string;
    dimensoes?: OlistProductPayload["dimensoes"];
  } = {};

  if (facts.preco !== undefined) out.precos = { preco: facts.preco };
  if (facts.gtin !== undefined) out.gtin = facts.gtin;

  if (withDimensoes) {
    if (facts.ncm !== undefined) out.ncm = facts.ncm;
    if (facts.largura || facts.altura || facts.profundidade || facts.pesoLiquido || facts.pesoBruto) {
      out.dimensoes = {
        largura: facts.largura,
        altura: facts.altura,
        comprimento: facts.profundidade,
        pesoLiquido: facts.pesoLiquido,
        pesoBruto: facts.pesoBruto
      };
    }
  }

  return out;
}

// Monta o corpo do POST/PUT /produtos do Tiny v3 para um produto (com variacoes).
// A marca NAO entra no payload aqui: retornamos `marcaNome` para o chamador resolver
// o id via /marcas (marca do Tiny e por id) e injetar `payload.marca = { id }`.
export function buildOlistProductPayload(
  parent: ExportProduct,
  variations: ExportProduct[] = []
): { payload: OlistProductPayload; marcaNome: string | null; variationImages: OlistVariationImages[] } {
  const sheet = fromJsonString<Record<string, any>>(parent.rawSpreadsheetData, {});
  const ai = parent.aiGenerations[0];
  // Produto "pulado" (sem titulo/descricao de IA) vai marcado p/ revisao: prefixo
  // REVISAR no nome (facil de achar/filtrar no Tiny) + descricao placeholder.
  const needsReview = !ai?.titleSeo;
  const baseTitle = (ai?.titleSeo || parent.originalName || "Produto").trim();
  const title = (needsReview ? `REVISAR - ${baseTitle}` : baseTitle).slice(0, 120);
  const REVIEW_HTML = "<p>REVISAR: produto enviado sem titulo e descricao definidos. Preencher antes de publicar.</p>";
  const html = comAvisoIlustrativo(
    ai?.descriptionHtml ? descriptionHtmlForExport(ai) : needsReview ? REVIEW_HTML : "",
    parent.plainPrintMode
  );
  const marcaNome = String(firstFilled(parent.brand, sheet["Marca do produto"], sheet.Marca) ?? "").trim() || null;
  // Fotos proprias ("Ja tenho minhas fotos") tem prioridade; senao, as aprovadas da IA.
  const links = resolveImageLinks(parent);
  const facts = factsToOlist(parent, "", true);

  const payload: OlistProductPayload = {
    descricao: title,
    sku: parent.sku || String(firstFilled(sheet["Código SKU"], sheet.Codigo) ?? "") || undefined,
    tipo: variations.length ? "V" : "S",
    unidade: "UN",
    // Mesmo titulo em `descricao` (nome) e `seo.titulo` (mantem o prefixo REVISAR).
    seo: { titulo: title },
    ...(facts.precos ? { precos: facts.precos } : {}),
    ...(facts.gtin ? { gtin: facts.gtin } : {}),
    ...(facts.ncm ? { ncm: facts.ncm } : {}),
    ...(facts.dimensoes ? { dimensoes: facts.dimensoes } : {}),
    ...(html ? { descricaoComplementar: html } : {}),
    ...(links.length ? { anexos: links.map((url) => ({ url, externo: false })) } : {})
  };

  // Estoque inicial do pai so quando NAO ha variacoes: com variacoes o saldo mora
  // em cada variacao (estoque.inicial), nao no produto pai.
  if (!variations.length && parent.stock != null) {
    payload.estoque = { inicial: parent.stock };
  }

  if (variations.length) {
    payload.variacoes = variations.map((child) => {
      const childFacts = factsToOlist(child, facts.precos?.preco, false);
      const variacao: OlistVariationPayload = {
        sku: child.sku || undefined,
        ...(childFacts.precos ? { precos: childFacts.precos } : {}),
        ...(childFacts.gtin ? { gtin: childFacts.gtin } : {}),
        ...(child.stock != null ? { estoque: { inicial: child.stock } } : {}),
        grade: gradeFromAttribute(variationAttribute(child.originalName, parent.originalName))
      };
      return variacao;
    });
    payload.grade = [...new Set(payload.variacoes.flatMap((child) => child.grade.map(({ chave }) => chave)))];
  }

  // Manter também os SKUs sem fotos para detectar duplicidades no conjunto todo.
  const variationImages = variations.map((child) => ({ sku: child.sku || "", links: resolveImageLinks(child) }));
  return { payload, marcaNome, variationImages };
}
