// Deteccao de produtos proibidos nos marketplaces (Mercado Livre e Shopee).
//
// Fontes (politicas oficiais, consolidadas em 2026-06):
// - Mercado Livre: central de ajuda, pasta "Produtos proibidos" (/ajuda/1028)
//   e artigos-filhos extraidos diretamente (1030 tabaco, 1032 armas,
//   1033 narcoticos, 1035 medicamentos, 1047 fauna/flora, 1048 fogos,
//   1056 decodificadores, 1066 loteria, 1462 cerol, 1486 GLP,
//   2515 substancias controladas, 18913 produtos inseguros).
// - Shopee: "Politica de Produtos Proibidos e Restritos" (texto oficial integral,
//   versao 2026-05-18, fornecido pelo operador) - replicas, alimentos de risco,
//   sem homologacao, medicamentos (incl. venda livre e fitoterapicos), armas
//   (inclui brancas, arcos, imobilizadores), fauna/flora, jogos de azar,
//   tabaco e TODOS os acessorios de fumo, extintores, isqueiros/inflamaveis,
//   livros digitais, espionagem, moeda/metais preciosos, aparelhos auditivos.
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
      "gas de pimenta",
      "replica de arma",
      "sinalizador aereo"
    ]
  },
  {
    category: "Cerol e linha cortante",
    marketplaces: BOTH,
    terms: ["cerol", "linha chilena"]
  },
  {
    category: "Armas brancas, arcos e laminas",
    marketplaces: SHOPEE,
    terms: [
      "soco ingles",
      "bastao retratil",
      "cassetete",
      "punhal",
      "adaga",
      "nunchaku",
      "balestra",
      "besta de caca",
      "faca retratil",
      "canivete automatico"
    ]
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
      "dichavador",
      "cbd",
      "canabidiol",
      "oleo de cannabis",
      "canhamo",
      "popper",
      "peyote"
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
      "toxina botulinica",
      "sibutramina",
      "ioimbina",
      "tribulus terrestris",
      "dioxido de cloro",
      "clorito de sodio",
      "prata coloidal",
      "minoxidil",
      "emagrecedor"
    ]
  },
  {
    category: "Saude (regras Shopee)",
    marketplaces: SHOPEE,
    terms: ["fitoterapico", "aparelho auditivo", "teste de hiv", "teste de covid", "autoteste covid"]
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
      "fumo de corda",
      "charuto",
      "nicotina",
      "essencia de nicotina",
      "adesivo de nicotina"
    ]
  },
  {
    category: "Acessorios de fumo (proibidos na Shopee, permitidos no ML)",
    marketplaces: SHOPEE,
    // "cachimbo da vela" e a capa do cabo de vela (autopeca), nao acessorio de fumo.
    exceptions: ["cachimbo da vela", "cachimbo de vela"],
    terms: ["cachimbo", "piteira", "seda para enrolar", "seda para cigarro", "narguile"]
  },
  {
    category: "Fauna e flora",
    marketplaces: BOTH,
    terms: [
      "animal silvestre",
      "animal vivo",
      "taxidermia",
      "marfim",
      "pele de animal silvestre",
      "passaro vivo",
      "filhote a venda",
      "coleira de choque",
      "coleira eletrica",
      "armadilha de caca",
      "armadilha para caca"
    ]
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
    category: "Loteria e jogos de azar",
    marketplaces: BOTH,
    terms: ["caca niquel", "maquina de cassino", "bilhete de aposta", "maquina de jogos de azar"]
  },
  {
    category: "Decodificadores e pirataria de sinal",
    marketplaces: BOTH,
    terms: [
      "lista iptv",
      "lista m3u",
      "receptor fta",
      "tv box desbloqueado",
      "desbloqueio de tv box",
      "canais pagos gratis",
      "decodificador de sinal"
    ]
  },
  {
    category: "GLP e transferencia de gas",
    marketplaces: BOTH,
    terms: ["botijao de gas", "cilindro de glp", "garrafa de glp", "transferidor de gas"]
  },
  {
    category: "Substancias controladas e pesticidas",
    marketplaces: BOTH,
    terms: [
      "pesticida",
      "agrotoxico",
      "raticida",
      "chumbinho",
      "amianto",
      "arsenico",
      "cloroformio",
      "mercurio liquido",
      "nitrito de sodio",
      "nitrato de sodio",
      "cafeina anidra"
    ]
  },
  {
    category: "Produtos inseguros (recall/alertas)",
    marketplaces: ML,
    terms: ["bola magnetica", "bolas magneticas", "brinquedo magnetico com pecas pequenas"]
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
    category: "Espionagem e vigilancia",
    marketplaces: BOTH,
    terms: ["camera espia", "gravador espiao", "keylogger", "bloqueador de sinal", "bloqueador de gps", "clonador de chave", "clonador de portao", "clonagem de chave"]
  },
  {
    category: "Inflamaveis e equipamentos de fogo (Shopee)",
    marketplaces: SHOPEE,
    // Autopecas que citam "gasolina" no nome (nao e combustivel a granel).
    exceptions: [
      "tampa do tanque",
      "tampa de tanque",
      "tanque de gasolina",
      "bomba de gasolina",
      "bomba de combustivel",
      "filtro de gasolina",
      "filtro de combustivel",
      "mangueira de gasolina",
      "bocal de gasolina",
      "sensor de gasolina",
      "boia de gasolina",
      "medidor de gasolina",
      "aditivo de gasolina",
      "valvula de gasolina",
      "registro de gasolina"
    ],
    terms: ["isqueiro", "acendedor de churrasco", "macarico a gas", "extintor", "gasolina", "querosene", "gnv"]
  },
  {
    category: "Produtos digitais (Shopee)",
    marketplaces: SHOPEE,
    terms: ["ebook", "e-book", "audiobook", "livro digital", "chave de ativacao", "licenca digital"]
  },
  {
    category: "Moeda e metais preciosos (Shopee)",
    marketplaces: SHOPEE,
    terms: ["barra de ouro", "barra de prata", "cedula em circulacao"]
  },
  {
    category: "Outros itens proibidos",
    marketplaces: SHOPEE,
    terms: [
      "cogumelo selvagem",
      "leite cru",
      "pneu usado",
      "bebida caseira",
      "licor caseiro",
      "uniforme policial",
      "distintivo policial",
      "placa veicular",
      "inseticida"
    ]
  },
  {
    category: "Simbolos de odio",
    marketplaces: BOTH,
    terms: ["suastica"]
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
    .join("[\\s-]+");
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
