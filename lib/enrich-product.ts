import { fromJsonString, toJsonString } from "@/lib/json";
import { parseDimCm, parseWeightKg } from "@/lib/ml-market";
import { prisma } from "@/lib/prisma";
import { modeloDaTarefa, orcamentoTokens, PARAMS_RACIOCINIO } from "@/lib/ai-model";

export type EnrichSource = "anuncio" | "ia";

export interface EnrichProposal {
  key: string; // coluna canonica da planilha
  label: string;
  value: string; // valor pronto para gravar (string, como a planilha guarda)
  source: EnrichSource;
}

interface FieldDef {
  key: string;
  label: string;
  // Chave CURTA usada de fato no rawSpreadsheetData (saida do normalizeSpreadsheetRow)
  // e lida pelo painel da planilha/export. Gravamos nela alem da `key` canonica.
  store: string;
  scalar?: "brand" | "gtin" | "ncm"; // tambem atualiza a coluna escalar do ProductReview
  aliases: string[]; // outras chaves onde o valor ja poderia estar (nao re-preenche)
  mlNames: string[]; // nomes de atributo no anuncio (normalizados) para casar a ficha
  aiKey: string; // chave esperada no JSON da IA
  kind: "text" | "weight" | "dim";
  noAi?: boolean; // nunca estimar por IA (ex.: codigo de barras)
}

// Campos da planilha que costumam vir vazios e que da pra preencher.
const FIELDS: FieldDef[] = [
  { key: "Marca do produto", label: "Marca", store: "Marca", scalar: "brand", aliases: ["Marca", "brand"], mlNames: ["marca", "brand"], aiKey: "marca", kind: "text" },
  {
    key: "GTIN/EAN (Código de Barras)",
    label: "GTIN/EAN",
    store: "GTIN",
    scalar: "gtin",
    aliases: ["GTIN", "gtin", "GTIN/EAN"],
    mlNames: ["gtin", "codigo universal de produto", "ean", "codigo de barras"],
    aiKey: "gtin",
    kind: "text",
    noAi: true // codigo de barras a IA NAO inventa
  },
  { key: "NCM", label: "NCM", store: "NCM", scalar: "ncm", aliases: ["ncm"], mlNames: ["ncm"], aiKey: "ncm", kind: "text" },
  { key: "Peso líquido (Kg)", label: "Peso líquido (Kg)", store: "PesoLiquido", aliases: ["PesoLiquido", "Peso (g)"], mlNames: ["peso liquido", "peso da unidade", "peso"], aiKey: "peso_liquido_kg", kind: "weight" },
  { key: "Peso bruto (Kg)", label: "Peso bruto (Kg)", store: "PesoBruto", aliases: ["PesoBruto"], mlNames: ["peso bruto", "peso da embalagem", "peso embalagem"], aiKey: "peso_bruto_kg", kind: "weight" },
  // Medidas SEMPRE da EMBALAGEM (produto embalado): prioriza os atributos "da
  // embalagem" do anuncio; so cai no produto nu se nao houver os da embalagem.
  { key: "Largura do Produto Embalado(cm)", label: "Largura (cm)", store: "Largura", aliases: ["Largura"], mlNames: ["largura da embalagem", "largura embalagem", "largura do pacote", "largura"], aiKey: "largura_cm", kind: "dim" },
  { key: "Altura do Produto Embalado(cm)", label: "Altura (cm)", store: "Altura", aliases: ["Altura"], mlNames: ["altura da embalagem", "altura embalagem", "altura do pacote", "altura"], aiKey: "altura_cm", kind: "dim" },
  { key: "Profundidade do produto Embalado(cm)", label: "Profundidade (cm)", store: "Profundidade", aliases: ["Profundidade", "Comprimento"], mlNames: ["comprimento da embalagem", "profundidade da embalagem", "comprimento embalagem", "profundidade embalagem", "comprimento do pacote", "comprimento", "profundidade"], aiKey: "profundidade_cm", kind: "dim" }
];

function norm(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function stripHtml(html: string | null | undefined) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

// Um valor "preenchido" de verdade? Para peso/medida, "0", "0,000", "0.0" NAO
// contam (sao placeholders) - assim a estimativa roda. Texto: qualquer nao-vazio.
function isMeaningful(field: FieldDef, text: string) {
  if (!text) return false;
  if (field.kind === "weight") return parseWeightKg(text) !== null;
  if (field.kind === "dim") return parseDimCm(text) !== null;
  return true;
}

// Valor ja presente na planilha (chave canonica ou alias) ou na coluna escalar.
// Ignora zeros em peso/medida (tratados como vazio).
function currentValue(sheet: Record<string, unknown>, field: FieldDef, scalars: Record<string, string | null>) {
  for (const key of [field.key, ...field.aliases]) {
    const text = String(sheet[key] ?? "").trim();
    if (isMeaningful(field, text)) return text;
  }
  if (field.scalar) {
    const text = String(scalars[field.scalar] ?? "").trim();
    if (isMeaningful(field, text)) return text;
  }
  return "";
}

function formatValue(field: FieldDef, raw: unknown): string {
  if (field.kind === "weight") {
    const kg = parseWeightKg(raw);
    return kg ? String(Number(kg.toFixed(3))) : "";
  }
  if (field.kind === "dim") {
    const cm = parseDimCm(raw);
    return cm ? String(Number(cm.toFixed(1))) : "";
  }
  const text = String(raw ?? "").trim();
  if (field.scalar === "ncm") {
    const digits = text.replace(/\D/g, "");
    return digits.length >= 8 ? digits.slice(0, 8) : "";
  }
  if (field.scalar === "gtin") {
    const digits = text.replace(/\D/g, "");
    return digits.length >= 8 ? digits : "";
  }
  return text;
}

// Mapa nome-normalizado -> valor, a partir da ficha tecnica do anuncio vinculado.
function attrsFromCandidate(attributes: unknown): Map<string, string> {
  const list = fromJsonString<any[]>(typeof attributes === "string" ? attributes : toJsonString(attributes), []);
  const map = new Map<string, string>();
  for (const attr of Array.isArray(list) ? list : []) {
    const name = norm(attr?.name ?? attr?.id ?? attr?.label);
    const value = String(attr?.value_name ?? attr?.value ?? "").trim();
    if (name && value && !map.has(name)) map.set(name, value);
  }
  return map;
}

function matchMl(attrs: Map<string, string>, field: FieldDef): string {
  for (const wanted of field.mlNames) {
    for (const [name, value] of attrs) {
      if (name === wanted || name.includes(wanted)) {
        const formatted = formatValue(field, value);
        if (formatted) return formatted;
      }
    }
  }
  return "";
}

// Calcula (sem persistir) os campos faltantes: ficha do anuncio primeiro, IA no resto.
export async function computeEnrichmentProposal(productReviewId: string): Promise<{ proposals: EnrichProposal[]; complete: boolean }> {
  const product = await prisma.productReview.findUnique({
    where: { id: productReviewId },
    include: {
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 }
    }
  });
  if (!product) return { proposals: [], complete: true };

  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  const scalars = { brand: product.brand, gtin: product.gtin, ncm: product.ncm };

  const decision = product.decisions[0];
  const linked = decision?.candidateId ? product.candidates.find((c) => c.id === decision.candidateId) : product.candidates[0];
  const attrs = attrsFromCandidate(linked?.attributes);

  const missing = FIELDS.filter((field) => !currentValue(sheet, field, scalars));
  if (!missing.length) return { proposals: [], complete: true };

  const proposals: EnrichProposal[] = [];
  const stillMissing: FieldDef[] = [];

  for (const field of missing) {
    const fromAd = matchMl(attrs, field);
    if (fromAd) {
      proposals.push({ key: field.key, label: field.label, value: fromAd, source: "anuncio" });
    } else {
      stillMissing.push(field);
    }
  }

  const aiFields = stillMissing.filter((field) => !field.noAi);
  if (aiFields.length) {
    const fromAi = await estimateWithAi(product.originalName, product.brand, product.aiGenerations[0]?.descriptionHtml, sheet, aiFields);
    for (const field of aiFields) {
      let aiValue: unknown = fromAi[field.aiKey];
      // Piso de 100g no peso BRUTO estimado pela IA: produto embalado pra envio nao
      // pesa menos que isso na pratica. So mexe na estimativa (source "ia"), nunca
      // num valor vindo do anuncio (esse entra pelo ramo fromAd, sem passar aqui).
      if (field.store === "PesoBruto") {
        const kg = parseWeightKg(aiValue);
        if (kg != null && kg < 0.1) aiValue = 0.1;
      }
      const value = formatValue(field, aiValue);
      if (value) proposals.push({ key: field.key, label: field.label, value, source: "ia" });
    }
  }

  return { proposals, complete: proposals.length === 0 };
}

async function estimateWithAi(
  name: string,
  brand: string | null,
  descriptionHtml: string | null | undefined,
  sheet: Record<string, unknown>,
  fields: FieldDef[]
): Promise<Record<string, unknown>> {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) return {};
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const model = modeloDaTarefa("AI_MODEL_ENRIQUECIMENTO");

  const desc = stripHtml(descriptionHtml || String(sheet["Principais informações do produto"] ?? "")).slice(0, 700);
  const keys = fields.map((f) => f.aiKey);
  const prompt = [
    `Produto: ${name}`,
    brand ? `Marca: ${brand}` : "",
    desc ? `Descricao: ${desc}` : "",
    "",
    "Estime APENAS os campos a seguir, com base no tipo de produto e como ele e vendido/enviado. Responda SOMENTE JSON com estas chaves:",
    keys.join(", "),
    "",
    "Regras:",
    "- Pesos em kg (numero, ponto decimal). peso_liquido_kg = o produto COMO E VENDIDO, COM o frasco/bisnaga/pote/tampa/embalagem primaria (NAO conte so o conteudo: 30ml de gel num frasco pesa bem mais que 30g), apenas SEM a caixa de envio. peso_bruto_kg = peso liquido + a caixa e protecao de envio (sempre MAIOR que o liquido e NUNCA menor que 0,1 kg / 100 g). Nunca use 0.",
    "- Medidas em cm (numero): largura_cm, altura_cm e profundidade_cm sao SEMPRE as dimensoes do produto EMBALADO PARA ENVIO (a caixa pronta pra despachar, com folga/protecao) - NUNCA as dimensoes do produto nu.",
    "- ncm com 8 digitos (so o codigo).",
    "- Estime um valor plausivel para o tipo de produto; use string vazia so se realmente nao der para estimar. Nao deixe peso/medida em 0."
  ]
    .filter(Boolean)
    .join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000); // era 25_000: GLM + variacao de provedor
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "AutomaTruth - Preenchimento de planilha"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Responda somente JSON valido, curto, sem markdown." },
          { role: "user", content: prompt }
        ],
        temperature: 0.2,
        max_tokens: orcamentoTokens(300),
        ...PARAMS_RACIOCINIO
      }),
      signal: controller.signal
    });
    const raw = await response.json();
    if (!response.ok) return {};
    const content = String(raw.choices?.[0]?.message?.content ?? "");
    const cleaned = content.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    return match ? JSON.parse(match[0]) : {};
  } catch {
    return {};
  } finally {
    clearTimeout(timeout);
  }
}

// Aplica os campos aceitos: grava na planilha (chave canonica) + coluna escalar +
// procedencia em enrichedFields. Nunca sobrescreve valor ja presente.
export async function applyEnrichment(productReviewId: string, accepted: EnrichProposal[]): Promise<number> {
  const product = await prisma.productReview.findUnique({
    where: { id: productReviewId },
    select: { rawSpreadsheetData: true, enrichedFields: true, brand: true, gtin: true, ncm: true }
  });
  if (!product) return 0;

  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  const enriched = fromJsonString<Record<string, string>>(product.enrichedFields, {});
  const existingScalars = { brand: product.brand, gtin: product.gtin, ncm: product.ncm };
  const scalars: { brand?: string; gtin?: string; ncm?: string } = {};
  let applied = 0;

  for (const item of accepted) {
    const field = FIELDS.find((f) => f.key === item.key);
    if (!field) continue;
    const value = formatValue(field, item.value);
    if (!value) continue;
    // nao sobrescreve valor ja presente (chave canonica, chave de armazenamento,
    // aliases ou coluna escalar).
    if (currentValue(sheet, field, existingScalars)) continue;

    // Grava na chave CANONICA e na chave CURTA de armazenamento (a que o painel da
    // planilha e o export realmente leem - era so a canonica que era escrita, por
    // isso peso/medidas "nao apareciam").
    sheet[field.key] = value;
    sheet[field.store] = value;
    enriched[field.key] = item.source === "ia" ? "ia" : "anuncio";
    applied += 1;

    // peso liquido tambem em gramas, que e o que a precificacao consome
    if (field.kind === "weight" && field.store === "PesoLiquido") {
      const kg = parseWeightKg(value);
      if (kg) sheet["Peso (g)"] = String(Math.round(kg * 1000));
    }
    if (field.scalar && !String(product[field.scalar] ?? "").trim()) {
      scalars[field.scalar] = value;
    }
  }

  if (!applied) return 0;

  await prisma.productReview.update({
    where: { id: productReviewId },
    data: {
      rawSpreadsheetData: toJsonString(sheet),
      enrichedFields: toJsonString(enriched),
      ...scalars
    }
  });
  return applied;
}
