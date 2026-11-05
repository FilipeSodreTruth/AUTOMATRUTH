import { fromJsonString } from "@/lib/json";
import { variationAttribute } from "@/lib/erp-export-shared";

export const BLING_ATTRIBUTES_KEY = "BlingVariationAttributes";

// Campo separado do nome original: editar o atributo nao altera a fonte da IA.
export function normalizeBlingAttributes(value: string): string {
  const text = value.trim();
  if (!text) return "";
  const seen = new Set<string>();
  return text.split(";").map(pair => {
    const parts = pair.split(":").map(p => p.trim());
    if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0].length > 20 || /[\r\n]/.test(pair)) {
      throw new Error("Use o formato Cor:Branco;Tamanho:33, com atributo e valor preenchidos (atributo com até 20 caracteres).");
    }
    const key = parts[0].toLocaleLowerCase("pt-BR");
    if (seen.has(key)) throw new Error(`Atributo repetido: ${parts[0]}.`);
    seen.add(key);
    return parts.join(":");
  }).join(";");
}

export function readBlingAttributes(rawSpreadsheetData: string | null | undefined): string {
  return String(fromJsonString<Record<string, unknown>>(rawSpreadsheetData, {})[BLING_ATTRIBUTES_KEY] ?? "").trim();
}

export function resolveBlingAttributes(product: { originalName: string; rawSpreadsheetData?: string | null }, parentName: string): string {
  return readBlingAttributes(product.rawSpreadsheetData) || variationAttribute(product.originalName, parentName);
}

const COLORS: Record<string, string> = {
  BRANCO: "Branco", BRANCA: "Branca", PRETO: "Preto", PRETA: "Preta", CINZA: "Cinza",
  "CINZA MESCLA": "Cinza Mescla", AZUL: "Azul", "AZUL ROYAL": "Azul Royal", "AZUL MARINHO": "Azul Marinho",
  VERDE: "Verde", AMARELO: "Amarelo", AMARELA: "Amarela", "AMARELO FLUOR": "Amarelo Fluor",
  VERMELHO: "Vermelho", VERMELHA: "Vermelha", MARROM: "Marrom", INCOLOR: "Incolor", FUME: "Fumê", NATURAL: "Natural"
};

// Sugestao conservadora: so colchetes com cores conhecidas e tamanhos explicitos.
// Nomes fora deste padrao seguem para revisao, nunca sao reescritos por suposicao.
export function suggestBlingAttributes(name: string): string | null {
  if (/^[^:;]{1,20}:[^:;]+(;[^:;]{1,20}:[^:;]+)*$/.test(name.trim())) {
    try { return normalizeBlingAttributes(name); } catch { return null; }
  }
  const tokens = [...name.matchAll(/\[([^\]]+)\]/g)].map(m => m[1].trim());
  if (!tokens.length) return null;
  const attributes: string[] = [];
  for (const token of tokens) {
    const normalized = token.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ");
    const color = COLORS[normalized];
    if (color) attributes.push(`Cor:${color}`);
    else if (/^(PP|P|M|G|GG|XG|XGG|XXG|[2-9]XG|\d{2})$/.test(normalized)) attributes.push(`Tamanho:${normalized}`);
    else return null;
  }
  try { return normalizeBlingAttributes(attributes.join(";")); } catch { return null; }
}
