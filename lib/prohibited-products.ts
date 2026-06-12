// Deteccao de produtos proibidos nos marketplaces (Mercado Livre e Shopee).
//
// Fontes (politicas oficiais, consolidadas em 2026-06):
// - Mercado Livre: ajuda "Produtos proibidos" (artigo 1029) - medicamentos,
//   drogas e utensilios, armas/municoes/explosivos, fauna silvestre/marfim,
//   produtos roubados/governamentais, telecom clonado, ingressos.
// - Shopee: "Politica de Produtos Proibidos e Restritos" (artigo 76226) -
//   replicas, alimentos de risco, sem homologacao, medicamentos/hormonios,
//   armas (inclui armas brancas), fauna/flora, ingressos, loteria/rifa.
//
// Observacao: bebidas alcoolicas sao "restritas" (nao proibidas) na Shopee e
// permitidas no ML com regras, portanto NAO entram aqui - a operacao vende vinhos.
// O matching e por palavra/frase inteira normalizada (sem acento, singular ou
// plural), entao "arma" nao casa com "armario".

export type Marketplace = "mercadolivre" | "shopee";

export type ProhibitedMatch = {
  term: string;
  category: string;
  marketplaces: Marketplace[];
};

type Rule = {
  terms: string[];
  category: string;
  marketplaces: Marketplace[];
  // Frases que anulam o alerta da regra (falsos positivos conhecidos).
  exceptions?: string[];
};

const BOTH: Marketplace[] = ["mercadolivre", "shopee"];
const ML: Marketplace[] = ["mercadolivre"];
const SHOPEE: Marketplace[] = ["shopee"];

const RULES: Rule[] = [
  {
    category: "Armas, municoes e explosivos",
    marketplaces: BOTH,
    exceptions: [
      "pistola de pintura",
      "pistola de cola",
      "pistola de massagem",
      "pistola de ar quente",
      "pistola de agua",
      "pistola de solda",
      "pistola de textura",
      "pistola pneumatica",
      "pistola de jardim",
      "pistola de limpeza"
    ],
    terms: [
      "arma de fogo",
      "pistola",
      "revolver",
      "espingarda",
      "fuzil",
      "carabina",
      "municao",
      "polvora",
      "granada",
      "explosivo",
      "dinamite",
      "silenciador de arma",
      "mira telescopica",
      "colete a prova de bala",
      "colete balistico",
      "fogos de artificio",
      "rojao",
      "arma de choque",
      "taser",
      "spray de pimenta",
      "gas de pimenta"
    ]
  },
  {
    category: "Armas brancas",
    marketplaces: SHOPEE,
    terms: ["soco ingles", "bastao retratil", "cassetete", "punhal", "adaga"]
  },
  {
    category: "Drogas e utensilios",
    marketplaces: BOTH,
    terms: [
      "maconha",
      "cannabis",
      "haxixe",
      "skunk",
      "cocaina",
      "lsd",
      "ecstasy",
      "mdma",
      "semente de maconha",
      "bong",
      "dichavador"
    ]
  },
  {
    category: "Medicamentos e hormonios",
    marketplaces: BOTH,
    terms: [
      "medicamento",
      "remedio",
      "antibiotico",
      "amoxicilina",
      "anticoncepcional",
      "anestesico",
      "dipirona",
      "paracetamol",
      "ibuprofeno",
      "rivotril",
      "clonazepam",
      "ozempic",
      "mounjaro",
      "semaglutida",
      "tirzepatida",
      "viagra",
      "cialis",
      "sildenafila",
      "tadalafila",
      "anabolizante",
      "esteroide",
      "testosterona",
      "trembolona",
      "stanozolol",
      "oxandrolona",
      "hormonio",
      "botox",
      "toxina botulinica"
    ]
  },
  {
    category: "Tabaco e cigarros eletronicos",
    marketplaces: BOTH,
    terms: [
      "cigarro",
      "cigarro eletronico",
      "vape",
      "vaper",
      "pod descartavel",
      "juul",
      "tabaco",
      "fumo de corda"
    ]
  },
  {
    category: "Fauna e flora",
    marketplaces: BOTH,
    terms: ["animal silvestre", "animal vivo", "taxidermia", "marfim", "pele de animal silvestre", "passaro vivo", "filhote a venda"]
  },
  {
    category: "Plantas e mudas",
    marketplaces: SHOPEE,
    terms: ["muda de planta", "planta viva"]
  },
  {
    category: "Ingressos e bilhetes",
    marketplaces: BOTH,
    terms: ["ingresso", "bilhete de loteria", "bilhete de transporte"]
  },
  {
    category: "Loteria, rifas e caixas surpresa",
    marketplaces: SHOPEE,
    terms: ["rifa", "raspadinha", "caixa misteriosa", "mystery box"]
  },
  {
    category: "Produtos oftalmologicos",
    marketplaces: ML,
    terms: ["lente de contato"]
  },
  {
    category: "Telecomunicacao irregular",
    marketplaces: BOTH,
    terms: ["celular clonado", "desbloqueio de imei", "imei adulterado", "gerador de imei"]
  },
  {
    category: "Replicas e falsificados",
    marketplaces: BOTH,
    terms: ["replica de marca", "produto falsificado", "primeira linha replica"]
  },
  {
    category: "Outros itens proibidos",
    marketplaces: SHOPEE,
    terms: ["botijao de gas", "cogumelo selvagem", "leite cru"]
  }
];

// Cache dos regex compilados (um por termo).
let compiled: Array<{
  regex: RegExp;
  exceptions: RegExp[];
  term: string;
  category: string;
  marketplaces: Marketplace[];
}> | null = null;

function compiledRules() {
  if (!compiled) {
    compiled = RULES.flatMap((rule) => {
      const exceptions = (rule.exceptions ?? []).map(termToRegex);
      return rule.terms.map((term) => ({
        regex: termToRegex(term),
        exceptions,
        term,
        category: rule.category,
        marketplaces: rule.marketplaces
      }));
    });
  }
  return compiled;
}

// Frase com limites de palavra; cada palavra aceita plural simples ("s"/"es")
// e plural de "-ao" ("municao" casa "municoes").
function termToRegex(term: string) {
  const words = normalizeText(term).split(/\s+/).filter(Boolean);
  const pattern = words
    .map((word) => {
      const escaped = escapeRegex(word);
      if (word.endsWith("ao")) return `${escaped.slice(0, -2)}(?:ao|oes|aes)`;
      return `${escaped}(?:es|s)?`;
    })
    .join("\\s+");
  return new RegExp(`(?:^|[^a-z0-9])${pattern}(?:[^a-z0-9]|$)`, "i");
}

export function checkProhibitedProduct(...texts: Array<string | null | undefined>): ProhibitedMatch[] {
  const haystack = normalizeText(texts.filter(Boolean).join(" \n "));
  if (!haystack) return [];
  const matches: ProhibitedMatch[] = [];
  for (const rule of compiledRules()) {
    if (rule.regex.test(haystack) && !rule.exceptions.some((exception) => exception.test(haystack))) {
      matches.push({ term: rule.term, category: rule.category, marketplaces: rule.marketplaces });
    }
  }
  return matches;
}

// Junta os marketplaces de todas as ocorrencias (ex.: "mercadolivre,shopee").
export function prohibitedMarketplacesOf(matches: ProhibitedMatch[]): Marketplace[] {
  return [...new Set(matches.flatMap((match) => match.marketplaces))];
}

export function marketplaceLabel(marketplace: string) {
  if (marketplace === "mercadolivre") return "Mercado Livre";
  if (marketplace === "shopee") return "Shopee";
  return marketplace;
}

function normalizeText(value: string) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
