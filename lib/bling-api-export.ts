import { AiGeneration, MercadoLivreCandidate, ProductImage, ProductReview, ReviewDecision } from "@prisma/client";
import { normalizeDescriptionHtml } from "@/lib/ai-copy";
import { fromJsonString } from "@/lib/json";

export type ExportProduct = ProductReview & {
  aiGenerations: AiGeneration[];
  decisions: ReviewDecision[];
  candidates: MercadoLivreCandidate[];
  images: ProductImage[];
};

// Ordem dos slots para a foto de capa ser sempre a de fundo branco.
const SLOT_ORDER = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"];

// Imagens APROVADAS do produto, como links externos para o Bling (capa primeiro).
export function approvedImageLinks(images: ProductImage[]): string[] {
  return [...(images || [])]
    .filter((img) => img.status === "approved" && img.publicUrl)
    .sort((a, b) => slotIndex(a.slot) - slotIndex(b.slot))
    .map((img) => img.publicUrl as string);
}

function slotIndex(slot: string) {
  const i = SLOT_ORDER.indexOf(slot);
  return i === -1 ? 99 : i;
}

// "0,750 kg" / "1.234,56" / 12.5 -> numero. Vazio/zero -> undefined.
function brNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : undefined;
  let text = String(value ?? "").replace(/[^\d.,-]/g, "").trim();
  if (!text) return undefined;
  if (text.includes(".") && text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
  else if (text.includes(",")) text = text.replace(",", ".");
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function firstFilled(...values: unknown[]) {
  for (const value of values) {
    if (value !== null && value !== undefined && String(value).trim() !== "") return value;
  }
  return null;
}

// Nome ja no formato de atributos do Bling? Ex.: "Cor:Preto;Tamanho:P".
function isAttributeFormat(value: unknown) {
  return /^[^:;]{1,20}:[^:;]+(;[^:;]{1,20}:[^:;]+)*$/.test(String(value ?? "").trim());
}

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

function variationAttribute(name: unknown, parentName: string) {
  const raw = isAttributeFormat(name) ? String(name).trim() : `Modelo:${nameDiffFromParent(name, parentName)}`;
  return raw.replace(/\s+/g, " ").trim();
}

interface SharedFields {
  preco?: number;
  gtin?: string;
  pesoLiquido?: number;
  pesoBruto?: number;
  dimensoes?: { largura?: number; altura?: number; profundidade?: number };
  tributacao?: { ncm: string };
}

// Campos de medida/identificacao comuns ao produto e a cada variacao.
function sharedFields(product: ExportProduct, fallbackPrice: unknown): SharedFields {
  const sheet = fromJsonString<Record<string, any>>(product.rawSpreadsheetData, {});
  const out: SharedFields = {};

  const preco = brNumber(firstFilled(product.price, sheet["Preço"], sheet.Preco, fallbackPrice));
  if (preco) out.preco = preco;

  const gtin = String(firstFilled(product.gtin, sheet["GTIN/EAN (Código de Barras)"], sheet.GTIN) ?? "").replace(/\D/g, "");
  if (gtin) out.gtin = gtin;

  const pl = brNumber(firstFilled(sheet["Peso líquido (Kg)"], sheet.PesoLiquido));
  if (pl) out.pesoLiquido = pl;
  const pb = brNumber(firstFilled(sheet["Peso bruto (Kg)"], sheet.PesoBruto, pl));
  if (pb) out.pesoBruto = pb;

  const largura = brNumber(firstFilled(sheet["Largura do Produto Embalado(cm)"], sheet.Largura));
  const altura = brNumber(firstFilled(sheet["Altura do Produto Embalado(cm)"], sheet.Altura));
  const profundidade = brNumber(firstFilled(sheet["Profundidade do produto Embalado(cm)"], sheet.Profundidade, sheet.Comprimento));
  if (largura || altura || profundidade) out.dimensoes = { largura, altura, profundidade };

  const ncm = String(firstFilled(product.ncm, sheet.NCM) ?? "").replace(/\D/g, "");
  if (ncm.length >= 8) out.tributacao = { ncm: ncm.slice(0, 8) };

  return out;
}

export interface BlingProductPayload {
  nome: string;
  codigo?: string;
  tipo: "P";
  situacao: "A";
  formato: "S" | "V";
  unidade: "UN";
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
  variacoes?: Array<{ id?: number; nome: string; codigo?: string; tipo: "P"; unidade: "UN"; situacao: "A"; formato: "S"; variacao: { nome: string }; descricaoCurta?: string; descricaoComplementar?: string; midia?: { imagens: { imagensURL: { link: string }[] } } } & SharedFields>;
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
  const html = ai?.descriptionHtml ? normalizeDescriptionHtml(ai.descriptionHtml) : needsReview ? REVIEW_HTML : "";
  const marca = String(firstFilled(parent.brand, sheet["Marca do produto"], sheet.Marca) ?? "").trim();
  // Fotos proprias ("Ja tenho minhas fotos") tem prioridade; senao, as aprovadas da IA.
  const own = fromJsonString<string[]>(parent.ownImages, []).filter((u) => typeof u === "string" && u.trim());
  const links = own.length ? own : approvedImageLinks(parent.images);

  const payload: BlingProductPayload = {
    nome: title,
    codigo: parent.sku || String(firstFilled(sheet["Código SKU"], sheet.Codigo) ?? "") || undefined,
    tipo: "P",
    situacao: "A",
    formato: variations.length ? "V" : "S",
    unidade: "UN",
    ...sharedFields(parent, ""),
    ...(marca ? { marca } : {}),
    // Descricao COMPLETA nos dois campos: "Descricao Curta (Principal)" e a
    // "Descricao Complementar" (mesma regra do CSV).
    ...(html ? { descricaoCurta: html, descricaoComplementar: html } : {}),
    ...(links.length ? { midia: { imagens: { imagensURL: links.map((link) => ({ link })) } } } : {})
  };

  if (variations.length) {
    payload.variacoes = variations.map((child) => {
      // Descricao da variacao: clonando -> vazio (herda no Bling); pai com "herdar
      // descricao" ligado -> a descricao do pai; senao -> a propria gerada.
      const childHtml = parent.cloneParentData
        ? ""
        : parent.shareParentDescription
          ? html
          : child.aiGenerations[0]?.descriptionHtml
            ? normalizeDescriptionHtml(child.aiGenerations[0].descriptionHtml)
            : "";
      // Imagens da variacao: as proprias (fotos proprias > IA aprovadas); se a
      // variacao nao tiver foto, herda as do pai. Antes a variacao ia SEM imagem.
      const childOwn = fromJsonString<string[]>(child.ownImages, []).filter((u) => typeof u === "string" && u.trim());
      const childLinks = childOwn.length ? childOwn : approvedImageLinks(child.images);
      const variationLinks = childLinks.length ? childLinks : links;
      return {
        nome: title,
        codigo: child.sku || undefined,
        tipo: "P" as const,
        unidade: "UN" as const,
        situacao: "A" as const,
        formato: "S" as const,
        variacao: { nome: variationAttribute(child.originalName, parent.originalName) },
        ...(childHtml ? { descricaoCurta: childHtml, descricaoComplementar: childHtml } : {}),
        ...(variationLinks.length ? { midia: { imagens: { imagensURL: variationLinks.map((link) => ({ link })) } } } : {}),
        ...sharedFields(child, payload.preco)
      };
    });
  }

  return payload;
}
