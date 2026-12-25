import { AiGeneration, MercadoLivreCandidate, ProductImage, ProductReview, ReviewDecision, Project } from "@prisma/client";
import { fromJsonString } from "@/lib/json";
import { ALL_SLOTS, REFERENCE_SLOTS, countsAsRequiredPhoto } from "@/lib/image-roles";
import { imageSetOf, requiredSlotsOf } from "@/lib/image-sets";

// Produto a exportar (review + relacoes). NEUTRO: independe do ERP de destino.
export type ExportProduct = ProductReview & {
  aiGenerations: AiGeneration[];
  decisions: ReviewDecision[];
  candidates: MercadoLivreCandidate[];
  images: ProductImage[];
  project?: { imageSet?: string | null; owner: { clientAccountId: string | null } } | null;
  webhookLogs?: Array<{ type: string; payload: string | null }>;
};

// Produto em modo "sem estampa" (ProductReview.plainPrintMode): a estampa e de
// marca licenciada e a IA nao pode desenha-la, entao as fotos saem com a peca
// lisa. Quando o operador nao compoe a arte real por cima, a descricao precisa
// avisar - senao o anuncio mostra uma peca lisa e entrega uma estampada.
// Idempotente: exportar de novo (ou re-exportar por cima) nao empilha o aviso.
const AVISO_ILUSTRATIVO =
  "<p><em>Imagens ilustrativas: a estampa do produto pode variar em relação à mostrada nas fotos.</em></p>";

export function comAvisoIlustrativo(html: string, plainPrintMode?: boolean | null) {
  if (!plainPrintMode) return html;
  const texto = String(html || "").trim();
  if (!texto) return html;
  if (/ilustrativ/i.test(texto)) return texto;
  return texto + AVISO_ILUSTRATIVO;
}

// Ordem dos slots para a foto de capa ser sempre a de fundo branco.
function slotIndex(slot: string, imageSet?: string) {
  const i = requiredSlotsOf(imageSet).indexOf(slot);
  return i === -1 ? 99 : i;
}

// Imagens APROVADAS do produto, como links externos (capa primeiro).
export function approvedImageLinks(images: ProductImage[], imageSet?: string): string[] {
  return [...(images || [])]
    .filter((img) => img.status === "approved" && img.publicUrl && (
      imageSet === "moveis" ? countsAsRequiredPhoto(img.slot, imageSet) : !img.slot.includes("-moveis-")
    ))
    .sort((a, b) => slotIndex(a.slot, imageSet) - slotIndex(b.slot, imageSet))
    .map((img) => img.publicUrl as string);
}

// Gate de exportacao: null = pode exportar. Array = lista de slots que faltam
// (foto aprovada), pro operador ver exatamente o motivo. So se aplica a projeto
// NOVO (requiresFullImageSet) e nao-baseOnly - projeto anterior a esta feature
// nunca e bloqueado (ver spec 2026-08-18-categorias-fotos-referencia-design.md).
//
// Exige a quantidade definida no projeto. Slots principais, referencias IA e
// fotos extra aprovadas podem compor o total; tabela de medidas nao conta.
export function missingRequiredImages(
  product: Pick<ExportProduct, "images" | "ownImages" | "project">,
  project: Pick<Project, "baseOnly" | "requiresFullImageSet"> & { requiredPhotoCount?: number; imageSet?: string | null; owner?: { clientAccountId: string | null } }
): string[] | null {
  if (project.baseOnly || !project.requiresFullImageSet) return null;
  const imageSet = imageSetOf(project.owner ? { ...project, owner: project.owner } : product.project);
  const requiredPhotoCount = imageSet === "moveis" ? 6 : project.requiredPhotoCount ?? ALL_SLOTS.length;
  // "Ja tenho minhas fotos": ownImages substitui o pipeline de IA por completo.
  const own = fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim());
  if (own.length) {
    if (requiredPhotoCount <= ALL_SLOTS.length || own.length >= requiredPhotoCount) return null;
    return Array.from({ length: requiredPhotoCount - own.length }, () => "foto própria");
  }
  const descartados = new Set(
    product.images.filter((img) => img.status === "discarded" && countsAsRequiredPhoto(img.slot, requiredPhotoCount, imageSet)).map((img) => img.slot)
  );
  const aprovadas = product.images.filter(
    (img) => img.status === "approved" && img.publicUrl && countsAsRequiredPhoto(img.slot, requiredPhotoCount, imageSet)
  ).length;
  const necessarias = Math.max(1, requiredPhotoCount - (imageSet === "moveis" || requiredPhotoCount === ALL_SLOTS.length ? descartados.size : 0));
  const faltam = necessarias - aprovadas;
  if (faltam <= 0) return null;
  const approvedSlots = new Set(product.images.filter((img) => img.status === "approved" && img.publicUrl).map((img) => img.slot));
  const availableSlots = [...requiredSlotsOf(imageSet), ...(imageSet === "moveis" ? [] : REFERENCE_SLOTS)]
    .filter((slot) => countsAsRequiredPhoto(slot, requiredPhotoCount, imageSet) && !approvedSlots.has(slot) && !descartados.has(slot));
  const missing: string[] = availableSlots.slice(0, faltam);
  while (missing.length < faltam) missing.push(`foto extra ${missing.length + 1}`);
  return missing;
}

// "0,750 kg" / "1.234,56" / 12.5 -> numero. Vazio/zero -> undefined.
export function brNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : undefined;
  let text = String(value ?? "").replace(/[^\d.,-]/g, "").trim();
  if (!text) return undefined;
  if (text.includes(".") && text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
  else if (text.includes(",")) text = text.replace(",", ".");
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function firstFilled(...values: unknown[]) {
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

export function variationAttribute(name: unknown, parentName: string) {
  const raw = isAttributeFormat(name) ? String(name).trim() : `Modelo:${nameDiffFromParent(name, parentName)}`;
  return raw.replace(/\s+/g, " ").trim();
}

// Fatos NEUTROS de medida/identificacao extraidos da planilha + modelo, em shape
// plano (sem aninhamento de nenhum ERP). Cada builder monta o formato do seu ERP.
export type ProductFacts = {
  preco?: number;
  gtin?: string;
  pesoLiquido?: number;
  pesoBruto?: number;
  largura?: number;
  altura?: number;
  profundidade?: number;
  ncm?: string;
};

// Extrai preco/gtin/pesos/dimensoes/ncm do produto (planilha + modelo). Mesma
// logica do antigo sharedFields, sem o aninhamento Bling.
export function productFacts(product: ExportProduct, fallbackPrice: unknown): ProductFacts {
  const sheet = fromJsonString<Record<string, any>>(product.rawSpreadsheetData, {});
  const out: ProductFacts = {};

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
  if (largura) out.largura = largura;
  if (altura) out.altura = altura;
  if (profundidade) out.profundidade = profundidade;

  const ncm = String(firstFilled(product.ncm, sheet.NCM) ?? "").replace(/\D/g, "");
  if (ncm.length >= 8) out.ncm = ncm.slice(0, 8);

  return out;
}

// Imagens a usar: fotos proprias ("Ja tenho minhas fotos") tem prioridade;
// senao, as aprovadas da IA.
export function resolveImageLinks(product: Pick<ExportProduct, "ownImages" | "images" | "project">): string[] {
  const own = fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim());
  return own.length ? own : approvedImageLinks(product.images, imageSetOf(product.project));
}
