import {
  manualDescriptionSources,
  descriptionHtmlForExport,
  isFinalManualDescription,
  variationPromptIncludesManualDescriptions
} from "@/lib/ai-copy";
import { fromJsonString } from "@/lib/json";
import { resolveBlingAttributes } from "@/lib/bling-variation-attributes";
import {
  ExportProduct,
  approvedImageLinks,
  comAvisoIlustrativo,
  firstFilled,
  productFacts,
  resolveImageLinks,
  variationAttribute
} from "@/lib/erp-export-shared";

// Re-export para nao quebrar imports existentes (rotas/CSV) que apontam para este modulo.
export { approvedImageLinks };
export type { ExportProduct };

// dimensoes.unidadeMedida do Bling v3: 0 = Metros, 1 = Centimetros, 2 = Milimetros.
// A planilha ja vem em CM ("Largura do Produto Embalado(cm)") e o CSV manda
// "Unidade de Medida: Centímetro" — a API estava indo SEM o campo, entao o Bling
// aplicava o padrao dele e a medida chegava na unidade errada.
export const BLING_UNIDADE_CENTIMETRO = 1;

// condicao do Bling v3: 0 = Nao especificado, 1 = Novo, 2 = Usado. Sem o campo o
// Bling grava "Nao especificado"; o CSV ja mandava "Novo" (bling-export.ts:215).
export const BLING_CONDICAO_NOVO = 1;

interface SharedFields {
  preco?: number;
  gtin?: string;
  pesoLiquido?: number;
  pesoBruto?: number;
  dimensoes?: { largura?: number; altura?: number; profundidade?: number; unidadeMedida: number };
  tributacao?: { ncm: string };
}

// Campos de medida/identificacao comuns ao produto e a cada variacao, no formato
// aninhado do Bling. Adaptador fino sobre productFacts (fatos neutros).
function sharedFields(product: ExportProduct, fallbackPrice: unknown): SharedFields {
  const facts = productFacts(product, fallbackPrice);
  const out: SharedFields = {};

  if (facts.preco !== undefined) out.preco = facts.preco;
  if (facts.gtin !== undefined) out.gtin = facts.gtin;
  if (facts.pesoLiquido !== undefined) out.pesoLiquido = facts.pesoLiquido;
  if (facts.pesoBruto !== undefined) out.pesoBruto = facts.pesoBruto;
  if (facts.largura || facts.altura || facts.profundidade) {
    out.dimensoes = {
      largura: facts.largura,
      altura: facts.altura,
      profundidade: facts.profundidade,
      unidadeMedida: BLING_UNIDADE_CENTIMETRO
    };
  }
  if (facts.ncm !== undefined) out.tributacao = { ncm: facts.ncm };

  return out;
}

export interface BlingProductPayload {
  nome: string;
  codigo?: string;
  tipo: "P";
  situacao: "A";
  formato: "S" | "V";
  unidade: "UN";
  // Todo produto sai como NOVO (0 = nao especificado seria o default do Bling).
  condicao: number;
  marca?: string;
  descricaoCurta?: string;
  descricaoComplementar?: string;
  // Bling baixa a imagem da URL e GUARDA INTERNAMENTE (confirmado pelo suporte),
  // sem precisar do modo "URL de imagens". Campo correto: imagens.imagensURL.
  midia?: { imagens: { imagensURL: { link: string }[] } };
  // Cada variacao tambem e um "produto" pro Bling: precisa de `tipo`, `unidade`,
  // `situacao` e `formato` (nao herda do pai). Faltando, da erro de validacao
  // (61 tipo / situacao invalida / formato obrigatorio). Formato da variacao = "S".
  // `id` so no UPDATE: o id da variacao no Bling, pra ele ATUALIZAR no lugar em vez
  // de tentar criar de novo ("variacao ja cadastrada"). Injetado por reconciliacao.
  variacoes?: Array<{ id?: number; nome: string; codigo?: string; tipo: "P"; unidade: "UN"; situacao: "A"; formato: "S"; condicao: number; variacao: { nome: string }; descricaoCurta?: string; descricaoComplementar?: string; midia?: { imagens: { imagensURL: { link: string }[] } } } & SharedFields>;
  [key: string]: unknown;
}

// Monta o corpo do POST/PUT /produtos do Bling para um produto (com suas variacoes).
export function buildBlingProductPayload(parent: ExportProduct, variations: ExportProduct[] = []): BlingProductPayload {
  const sheet = fromJsonString<Record<string, any>>(parent.rawSpreadsheetData, {});
  const ai = parent.aiGenerations[0];
  // Produto "pulado" (sem titulo/descricao de IA) vai pro Bling marcado p/ revisao:
  // prefixo REVISAR no nome (facil de achar/filtrar no Bling) + descricao placeholder.
  const needsReview = !ai?.titleSeo;
  const baseTitle = (ai?.titleSeo || parent.originalName || "Produto").trim();
  const title = (needsReview ? `REVISAR - ${baseTitle}` : baseTitle).slice(0, 120);
  const REVIEW_HTML = "<p>REVISAR: produto enviado sem titulo e descricao definidos. Preencher antes de publicar.</p>";
  const html = comAvisoIlustrativo(
    ai?.descriptionHtml ? descriptionHtmlForExport(ai) : needsReview ? REVIEW_HTML : "",
    parent.plainPrintMode
  );
  const marca = String(firstFilled(parent.brand, sheet["Marca do produto"], sheet.Marca) ?? "").trim();
  // Fotos proprias ("Ja tenho minhas fotos") tem prioridade; senao, as aprovadas da IA.
  const links = resolveImageLinks(parent);

  const payload: BlingProductPayload = {
    nome: title,
    codigo: parent.sku || String(firstFilled(sheet["Código SKU"], sheet.Codigo) ?? "") || undefined,
    tipo: "P",
    situacao: "A",
    formato: variations.length ? "V" : "S",
    unidade: "UN",
    condicao: BLING_CONDICAO_NOVO,
    ...sharedFields(parent, ""),
    ...(marca ? { marca } : {}),
    // Descricao COMPLETA nos dois campos: "Descricao Curta (Principal)" e a
    // "Descricao Complementar" (mesma regra do CSV).
    ...(html ? { descricaoCurta: html, descricaoComplementar: html } : {}),
    ...(links.length ? { midia: { imagens: { imagensURL: links.map((link) => ({ link })) } } } : {})
  };

  if (variations.length) {
    payload.variacoes = variations.map((child) => {
      const childManualDescriptions = manualDescriptionSources(child);
      const childHasManualDescription = childManualDescriptions.length > 0 || isFinalManualDescription(child.aiGenerations[0]?.promptUsed);
      const childCopyHasManualContext = variationPromptIncludesManualDescriptions(
        child.aiGenerations[0]?.promptUsed,
        parent.originalName,
        childManualDescriptions
      );
      const childGeneratedHtml = child.aiGenerations[0]?.descriptionHtml &&
        (!childHasManualDescription || childCopyHasManualContext)
        ? descriptionHtmlForExport(child.aiGenerations[0])
        : "";
      // Sem texto manual proprio, mantem os modos de heranca atuais. Com texto
      // manual, a descricao propria gerada (com contexto do pai) prevalece.
      const childHtml = childHasManualDescription
        ? childGeneratedHtml
        : parent.cloneParentData
          ? ""
          : parent.shareParentDescription
            ? html
            : childGeneratedHtml;
      // Imagens da variacao: as proprias (fotos proprias > IA aprovadas); se a
      // variacao nao tiver foto, herda as do pai. Antes a variacao ia SEM imagem.
      const childLinks = resolveImageLinks(child);
      const variationLinks = childLinks.length ? childLinks : links;
      return {
        nome: title,
        codigo: child.sku || undefined,
        tipo: "P" as const,
        unidade: "UN" as const,
        situacao: "A" as const,
        formato: "S" as const,
        condicao: BLING_CONDICAO_NOVO,
        variacao: { nome: resolveBlingAttributes(child, parent.originalName) },
        ...(childHtml ? { descricaoCurta: childHtml, descricaoComplementar: childHtml } : {}),
        ...(variationLinks.length ? { midia: { imagens: { imagensURL: variationLinks.map((link) => ({ link })) } } } : {}),
        ...sharedFields(child, payload.preco)
      };
    });
  }

  return payload;
}
