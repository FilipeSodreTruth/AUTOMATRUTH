import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CURATED_ICONS } from "@/lib/card-icons";

// ===========================================================================
// DIRETOR DE ARTE das imagens do produto.
//
// Espelha o fluxo da descricao (lib/ai-copy): UMA chamada ao mesmo modelo de IA
// (OpenRouter) que LE a base de conhecimento de criativos + analisa a descricao
// e TODAS as fotos do produto (multimodal) e DECIDE a identidade visual das 4
// imagens de uma vez: cor de destaque (hex), tema/mundo, tipografia e a copy de
// cada imagem. Esse brief e injetado nas 4 geracoes do Codex para que saiam
// CONSISTENTES (mesma cor/tema), em vez de cada imagem decidir sozinha e destoar.
// ===========================================================================

// A mesma base que o agente GPT do cliente usa (arquivos versionados em scripts/).
// O diretor le, decide e condensa - assim o Codex nao precisa mais carregar essa
// base inteira por imagem (consistencia + economia de tokens de entrada).
const KNOWLEDGE_FILES = [
  "base-conhecimento-resumo.md",
  "categorias-visuais.md",
  "arquivo-5-direcao-de-cena.md",
  "personas-e-objecoes.md",
  "arquivo-6-copy-visual.md",
];

export function readKnowledge(): string {
  const dir = join(process.cwd(), "scripts");
  const parts: string[] = [];
  for (const name of KNOWLEDGE_FILES) {
    const p = join(dir, name);
    if (!existsSync(p)) continue;
    try {
      const text = readFileSync(p, "utf8").trim();
      if (text) parts.push(`===== ${name} =====\n${text}`);
    } catch {
      /* arquivo ausente/ilegivel: ignora, o diretor degrada com o que tiver */
    }
  }
  return parts.join("\n\n");
}

// Formato do brief que o diretor devolve (e que as 4 imagens compartilham).
export type ArtDirection = {
  categoria?: string;
  tipo_compra?: string;
  dna_visual?: string;
  cor_destaque?: { hex?: string; nome?: string };
  cor_secundaria?: { hex?: string; nome?: string };
  neutro?: { hex?: string; nome?: string };
  tema_mundo?: string;
  tipografia?: string;
  tom_de_voz?: string;
  persona?: string;
  objecoes?: string[];
  beneficios?: string[];
  img1_fundo?: string;
  // Qual das fotos de referencia anexadas (1-based) melhor mostra o angulo que cada
  // slot precisa. O worker usa pra mandar a foto CERTA em vez de sempre a primeira -
  // sem isso o modelo inventa o lado/verso do produto (a API recebe 1 foto so).
  referencia_por_imagem?: Record<string, number>;
  // Imagens (1-4) cujo angulo NAO aparece em nenhuma foto anexada. Nesses slots o
  // prompt troca "gire a camera" por "varie so o enquadramento" - sem isso o
  // modelo fabrica a face do produto que ninguem fotografou.
  imagens_sem_angulo_real?: number[];
  // Rotulo do que o diretor VE em cada foto anexada (1-based, mesma numeracao de
  // referencia_por_imagem). Julgamento agregado ("quais angulos faltam?") o modelo
  // erra - devolveu [] pra dois produtos sem nenhuma foto da base. Observacao por
  // item ele acerta, e dela o codigo DERIVA imagens_sem_angulo_real (deriveSemAngulo)
  // e barra card de infografico como referencia (eligibleReferenceUrls).
  fotos?: Array<{ n?: number; angulo?: string; tipo?: string }>;
  img2_specs?: {
    headline?: string;
    subheadline?: string;
    layout?: string;
    itens?: Array<{ titulo?: string; descricao?: string; icone?: string }>;
    beneficios_rodape?: string[];
  };
  img3_avaliacoes?: {
    headline?: string;
    subheadline?: string;
    layout?: string;
    cards?: Array<{ iniciais?: string; texto?: string }>;
    beneficios_rodape?: string[];
  };
  img4_ambiente?: {
    cena?: string;
    uso?: string;
    luz?: string;
    escala?: string;
  };
};

const SCHEMA_HINT = `{
  "categoria": "categoria/nicho do produto",
  "tipo_compra": "racional | emocional | impulso | tecnico",
  "dna_visual": "1 frase: o sentimento/estilo geral do conjunto (ex.: tech limpo e confiavel)",
  "cor_destaque": { "hex": "#RRGGBB", "nome": "nome da cor" },
  "cor_secundaria": { "hex": "#RRGGBB", "nome": "nome" },
  "neutro": { "hex": "#RRGGBB", "nome": "branco/cinza claro de apoio" },
  "tema_mundo": "o mundo/cenario coerente com o produto, usado nos fundos das imagens com grafismo",
  "tipografia": "estilo da fonte display (ex.: sem-serifa bold tech; divertida 3D infantil; elegante serifada)",
  "tom_de_voz": "como a copy fala (ex.: direto e tecnico; acolhedor; divertido)",
  "persona": "quem compra (1 frase)",
  "objecoes": ["principais duvidas/objecoes a remover"],
  "beneficios": ["5 a 7 beneficios REAIS do produto, traduzidos em ganho pro cliente"],
  "img1_fundo": "nuance da foto principal fundo branco: ANGULO e o que destacar dos itens reais. NAO descreva a cor do fundo - ele e sempre branco puro, nunca cinza",
  "fotos": [{ "n": 1, "angulo": "frontal | lateral | verso | topo | base | detalhe | indefinido", "tipo": "produto | card | embalagem" }],
  "referencia_por_imagem": { "1": 1, "2": 1, "3": 1, "4": 1 },
  "imagens_sem_angulo_real": [],
  "img2_specs": {
    "headline": "headline de BENEFICIO, max 6-8 palavras (nomeia o ganho, nao o produto)",
    "subheadline": "1 sub-headline curta",
    "layout": "composicao DESTA imagem, escolhida pra ESTE produto (onde fica o produto e quanto ocupa, como os blocos de conteudo se distribuem, formato dos paineis, se o fundo e cena tematica ou limpo). NAO repita o mesmo layout da img3.",
    "itens": [{ "titulo": "titulo curto em bold", "descricao": "1 linha de apoio", "icone": "um nome da LISTA DE ICONES abaixo" }],
    "beneficios_rodape": ["ATE 4 rotulos, cada um extraido de um dado REAL da descricao; devolva MENOS (ou []) em vez de completar com rotulo inventado"]
  },
  "img3_avaliacoes": {
    "headline": "headline estilo 'Quem comprou recomenda'",
    "subheadline": "sub-headline curta",
    "layout": "composicao DESTA imagem, DIFERENTE da img2 (nao repita 'cards empilhados a esquerda + produto a direita' se ja usou algo parecido na img2)",
    "cards": [{ "iniciais": "M.S.", "texto": "1-2 frases de avaliacao criveis (sem exagero, sem dado inventado)" }],
    "beneficios_rodape": ["ATE 4 rotulos, cada um extraido de um dado REAL da descricao; devolva MENOS (ou []) em vez de completar com rotulo inventado"]
  },
  "img4_ambiente": {
    "cena": "ambiente real coerente com o uso do produto",
    "uso": "como o produto aparece SENDO USADO/em funcionamento na cena (acao concreta)",
    "luz": "direcao e qualidade da luz",
    "escala": "objeto de referencia de escala (copo, celular, mao em contexto). Se o produto for ELETRICO e a cena mostrar ele ACESO/energizado, a mao de escala NUNCA toca a parte ativa (contato com algo aceso/quente e contraditorio) - use outro objeto ou uma mao numa parte nao energizada (interruptor, fio, suporte)"
  }
}`;

export function buildArtDirectionPrompt({
  title,
  desc,
  photoCount = 1,
}: {
  title: string;
  desc: string;
  photoCount?: number;
}) {
  const knowledge = readKnowledge();
  const iconList = CURATED_ICONS.join(", ");
  return `Voce e um DIRETOR DE ARTE especialista em criativos de alta conversao para marketplace (Mercado Livre/Shopee/Amazon).
Sua tarefa: a partir da DESCRICAO e das ${photoCount} FOTO(S) reais do produto anexadas, DECIDIR a identidade visual UNICA de um conjunto de 4 imagens e devolve-la como brief.

As 4 imagens sao: (1) foto principal fundo branco, (2) especificacoes/beneficios com grafismo, (3) prova social/avaliacoes com grafismo, (4) foto ambientada (lifestyle) com o produto SENDO USADO.

REGRAS CRITICAS:
- CONSISTENCIA: escolha UMA paleta (cor de destaque + secundaria + neutro) derivada da COR REAL e da marca do produto vista nas fotos. As imagens 2, 3 e 4 DEVEM usar a MESMA paleta - nunca cores diferentes entre elas.
- FIDELIDADE: baseie tudo no produto REAL das fotos e nos dados da descricao. NAO invente especificacoes, medidas, funcionalidades, premios nem numeros.
- A base de conhecimento abaixo e CONDICIONAL por categoria: aplique so o que combina com ESTE produto (um eletronico/ferramenta/cosmetico NAO leva estilo de brinquedo; so infantil/ludico leva fonte divertida e cores vivas).
- Toda a copy em portugues do Brasil. Sem preco, sem "frete gratis", sem promessa absoluta, sem emoji.
- ACENTUACAO: a copy (headline, subheadline, itens, rodape, avaliacoes) vai ESCRITA DENTRO DA IMAGEM. Use a acentuacao COMPLETA e correta do portugues: "precisão", "mãos", "liberação", "mecânica", "lançador", "obstáculo", "você" - NUNCA "precisao", "maos", "liberacao". Este prompt esta escrito sem acento por limitacao tecnica; a SUA resposta NAO pode imitar isso.
- Para CADA item de img2_specs, escolha um "icone" que combine com o significado do item, SOMENTE desta lista: ${iconList}. Se nada encaixar, use "circle-check".
- FAIXA DE RODAPE ("beneficios_rodape"): o numero de rotulos NAO e uma cota a preencher. Cada rotulo tem que apontar pra um dado que existe na descricao (spec da ficha, item da embalagem, caracteristica citada). PROIBIDO completar a faixa com promessa de LOGISTICA ou de VENDA que a descricao nao da: "envio imediato", "entrega rapida", "produto original", "garantia de qualidade", "kit completo", "qualidade premium", "alta durabilidade". Se so sobrarem 2 dados reais, devolva 2. Se a imagem 2 ja usou todos, devolva [].
- DADOS: extraia os itens de spec e os beneficios da FICHA TECNICA, do CONTEUDO DA EMBALAGEM e do MODO DE USO da descricao (nao so do paragrafo inicial de marketing). Prefira SEMPRE o dado concreto da ficha (numero, medida, material, sensor, compatibilidade) a um adjetivo generico ("alta qualidade", "muito resistente"). Se a ficha contradiz a prosa de marketing, a FICHA vence. EXCECAO: peso (liquido ou bruto), largura, altura, profundidade, medida da embalagem, NCM, SKU, GTIN e codigo de barras NAO sao spec nem beneficio - existem por causa de frete e nota fiscal. Nunca vire headline, item de spec, rotulo de rodape ou legenda. Medida so entra quando for especificacao de USO declarada na descricao (ex.: "capacidade 5 litros", "rosca 1/2 polegada"), nunca a medida da caixa nem o peso de envio.
- LAYOUT: voce decide a composicao das imagens 2 e 3 (campos "layout"), coerente com ESTE produto - nao existe molde obrigatorio. As duas NAO podem ter a mesma composicao entre si. Mantenha os textos legiveis sobre paineis/areas de fundo solido.
- NAO caia no layout padrao por inercia. "Produto a direita + coluna de blocos a esquerda" e o arranjo mais obvio e ja saturou - so escolha ele se for MESMO o melhor pra este produto, e nesse caso a imagem 2 e a 3 tem que diferir em outra coisa forte (produto centralizado, blocos em grade 2x2, faixa horizontal, produto sangrando pra fora do quadro, texto em cima/embaixo em vez de na lateral, close em detalhe do produto com os blocos ao redor). Formato do produto manda: objeto alto/vertical pede composicao diferente de objeto largo/circular.
- FOTOS ANEXADAS ("fotos"): as ${photoCount} foto(s) estao numeradas na ordem em que aparecem (1 = primeira). Devolva UMA entrada por foto, com o numero dela e o que voce REALMENTE ve, sem deduzir:
  * "angulo": "frontal" (de cima/de frente, o lado que o usuario ve em uso) | "lateral" (de lado/perfil) | "verso" (de tras) | "topo" (olhando de cima em diagonal) | "base" (a parte de baixo, onde ficam sensor/pes/tampa de pilha) | "detalhe" (close de uma parte) | "indefinido" (nao da pra dizer).
  * "tipo": "produto" (foto limpa so do produto) | "card" (arte/infografico/montagem com texto, selo, headline ou grafismo por cima) | "embalagem" (a caixa/blister, nao o produto).
  Seja literal: se a foto tem texto desenhado por cima, ela e "card", mesmo que o produto apareca nela.
- REFERENCIA POR IMAGEM ("referencia_por_imagem"): as ${photoCount} foto(s) anexadas estao numeradas na ordem em que aparecem (1 = primeira). Para cada uma das 4 imagens, informe o NUMERO da foto que melhor mostra o angulo que aquela imagem precisa (1 = frontal/principal, 2 = lateral, 3 = verso/oposto, 4 = de cima ou detalhe de uso). Se nenhuma foto mostrar aquele angulo, aponte a que mais se aproxima.
- ANGULO SEM REFERENCIA ("imagens_sem_angulo_real"): olhe de verdade as fotos anexadas e liste o NUMERO das imagens (1-4) cujo angulo NAO existe em nenhuma delas. Ex.: se todas as fotos sao frontais, a imagem 2 (lateral), a 3 (verso) e a 4 (de cima) entram na lista. Seja RIGOROSO: so deixe de fora da lista o angulo que voce REALMENTE consegue ver numa foto - na duvida, inclua. Marcar de menos faz a imagem ser gerada com uma face do produto INVENTADA, que e o pior erro possivel num anuncio. Se as fotos cobrem todos os angulos, devolva [].

Responda SOMENTE com JSON valido, sem markdown, exatamente neste formato (preencha com conteudo REAL do produto, nao copie as instrucoes):
${SCHEMA_HINT}

===== BASE DE CONHECIMENTO (use para decidir, nao copie literalmente) =====
${knowledge || "(base de conhecimento indisponivel - decida pela foto e descricao)"}
===== FIM DA BASE =====

Titulo do produto: ${title}

Descricao / informacoes (unica fonte de dados reais):
${desc || "Nao informada"}`;
}

// Chama o modelo (mesmo padrao do ai-copy, porem MULTIMODAL: manda as fotos) e
// devolve o brief estruturado. Lanca em erro de API/timeout (o robo faz fallback).
export async function generateArtDirection({
  title,
  desc,
  photoUrls,
  tentativa = 1,
}: {
  title: string;
  desc: string;
  photoUrls: string[];
  // Uso interno: a 2a tentativa quando a copy volta sem acento (copySemAcento).
  tentativa?: number;
}): Promise<{ artDirection: ArtDirection; raw: string }> {
  const apiKey = process.env.AI_API_KEY;
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  // Modelo PROPRIO do diretor de arte (separado do AI_MODEL). Vazio = GLM 5.3
  // Flash. Comparativo de 2026-09-23 (9 produtos, 3 projetos): brief completo 9/9
  // nos dois, GLM ~3,6x mais barato, textos de spec mais concretos e rotulo de
  // foto mais literal (acertou "embalagem" e "produto" onde o Gemini disse
  // "card"). Rollback sem deploy: AI_MODEL_ART_DIRECTION="google/gemini-3-flash-preview".
  const model = process.env.AI_MODEL_ART_DIRECTION || "z-ai/glm-5.3-flash";
  if (!apiKey) throw new Error("AI_API_KEY nao configurado");

  // No maximo 8 fotos pro diretor (era 5). O corte e na ORDEM DO ANUNCIO: com 5, um
  // anuncio que poe a foto de topo na posicao 7 fazia o diretor nunca ver aquele
  // angulo. 8 amplia o cardapio sem estourar tokens - ele continua devolvendo 4
  // mapeamentos (um por slot), as demais ficam como candidatas.
  const photos = photoUrls.filter((u) => typeof u === "string" && /^https?:\/\//i.test(u)).slice(0, 8);
  const prompt = buildArtDirectionPrompt({ title, desc, photoCount: photos.length || 1 });

  const userContent: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  for (const url of photos) userContent.push({ type: "image_url", image_url: { url } });

  const controller = new AbortController();
  // 90s (era 45): o GLM leva ~13s em media, 23s no pior caso medido. Folga pra
  // variacao de provedor - estourar aqui faz o robo gerar SEM brief.
  const timeout = setTimeout(() => controller.abort(), 90_000);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "Central Visual de Curadoria - Diretor de Arte",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Voce e um diretor de arte. Responda somente JSON valido, sem markdown, seguindo exatamente o formato pedido." },
          { role: "user", content: userContent },
        ],
        temperature: 0.4,
        // 4000 (era 2000): o brief ganhou os campos de layout e
        // referencia_por_imagem. Estourar o teto trunca o JSON no meio, o parse
        // falha e o produto inteiro gera SEM direcao de arte (cai no catch de
        // generateArtDirection) - o modo fallback ignora layout, paleta e copy,
        // entao a falha nao aparece como erro, aparece como imagem generica.
        max_tokens: 8000,
        // GLM e modelo de RACIOCINIO: o raciocinio sai deste mesmo orcamento (8000,
        // era 4000). "minimal" e o piso - ele nao aceita desligar. O gargalo de tempo
        // e o provedor, nao o raciocinio: pedir o de maior vazao. Modelo sem
        // raciocinio (Gemini, no rollback) ignora os dois campos.
        reasoning: { effort: "minimal" },
        provider: { sort: "throughput" },
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Tempo limite do diretor de arte excedido apos 90 segundos");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const raw = await response.json();
  if (!response.ok) throw new Error(`Erro IA ${response.status}: ${JSON.stringify(raw)}`);

  const content = raw.choices?.[0]?.message?.content ?? "";
  const artDirection = parseArtDirectionJson(content);
  // TRAVA de acento: a copy vai escrita DENTRO da imagem, e o prompt (sem acento
  // por limitacao tecnica) as vezes e imitado - 1 em 18 briefs do GLM no
  // comparativo, mesmo com a regra explicita no prompt. Pede de novo UMA vez; se
  // a segunda tambem vier assim, segue com ela (brief sem acento e melhor que
  // robo gerando sem brief nenhum).
  if (tentativa < 2 && copySemAcento(artDirection).length) {
    return generateArtDirection({ title, desc, photoUrls, tentativa: tentativa + 1 });
  }
  artDirection.imagens_sem_angulo_real = deriveSemAngulo(artDirection);
  stripDadoDeFicha(artDirection);
  return { artDirection, raw: JSON.stringify(raw) };
}

// Rotulo que virou argumento de venda em cima de dado de FRETE ou de NOTA FISCAL.
// Casa "0,45 kg", "Peso bruto", "12 x 8 cm", "NCM 8421", "GTIN 789..." - e deixa
// passar especificacao de USO ("capacidade 5 litros", "rosca 1/2 polegada"), que
// o dono liberou explicitamente.
const DADO_DE_FICHA =
  /(\bpeso\b|\bncm\b|\bgtin\b|\bean\b|c[oó]digo de barras|\bsku\b|\d+[.,]?\d*\s*(kg|g|gramas?|quilos?)\b|(largura|altura|profundidade|comprimento|dimens|medida)[^.]{0,20}\d)/i;

// TRAVA MECANICA do brief. O prompt do diretor de arte ja proibe (ver EXCECAO na
// regra DADOS), mas prompt e instrucao, nao garantia - mesma licao do clampTitleSeo.
// Age no BRIEF porque ele e a fonte dos DOIS caminhos: o texto do prompt de imagem
// (TEXT_CARD_MODE=ai) e o compositor de card por codigo (composite, lib/card-model.ts),
// que nao passa por filtro nenhum. Depois que a imagem virou pixel nao da mais pra
// filtrar - aqui e o ultimo ponto onde o texto ainda e texto.
export function stripDadoDeFicha(ad: ArtDirection): void {
  const limpo = (lista: unknown): string[] =>
    (Array.isArray(lista) ? lista : []).map(String).filter((x) => !DADO_DE_FICHA.test(x));

  if (ad.img2_specs) {
    ad.img2_specs.beneficios_rodape = limpo(ad.img2_specs.beneficios_rodape);
    if (Array.isArray(ad.img2_specs.itens)) {
      ad.img2_specs.itens = ad.img2_specs.itens.filter(
        (item) => !DADO_DE_FICHA.test(`${item?.titulo ?? ""} ${item?.descricao ?? ""}`)
      );
    }
  }
  if (ad.img3_avaliacoes) {
    ad.img3_avaliacoes.beneficios_rodape = limpo(ad.img3_avaliacoes.beneficios_rodape);
  }
  if (Array.isArray(ad.beneficios)) ad.beneficios = limpo(ad.beneficios);
}

// Angulo que cada slot pede. O slot 1 nao entra: ele nao tem angleRule (usa o
// frontal/3-4 frontal que qualquer foto de produto cobre).
const ANGULO_DO_SLOT: Record<number, string> = { 2: "lateral", 3: "verso", 4: "topo" };

// imagens_sem_angulo_real DERIVADO dos rotulos por foto, unido ao que o modelo
// declarou. E uniao, nao substituicao: entrar na lista so troca "gire a camera" por
// "varie o enquadramento", entao errar PRA MAIS custa variedade; errar pra MENOS faz
// o gerador desenhar uma face que ninguem fotografou (caso real: base do mouse com
// sensor e tampa de pilha inventados). Sem o campo "fotos" (brief antigo em cache)
// devolve o que o modelo mandou, sem mexer.
export function deriveSemAngulo(artDirection: ArtDirection): number[] {
  const declarado = (Array.isArray(artDirection.imagens_sem_angulo_real)
    ? artDirection.imagens_sem_angulo_real.map(Number)
    : []
  ).filter((n) => Number.isInteger(n));

  const fotos = artDirection.fotos;
  if (!Array.isArray(fotos) || !fotos.length) return [...new Set(declarado)].sort((a, b) => a - b);

  // So foto de PRODUTO conta como cobertura de angulo: card e embalagem nao mostram
  // o produto por aquele lado.
  const cobertos = new Set(
    fotos
      .filter((f) => f && String(f.tipo ?? "produto").toLowerCase() === "produto")
      .map((f) => String(f.angulo ?? "").trim().toLowerCase())
      .filter(Boolean)
  );

  const derivado = Object.entries(ANGULO_DO_SLOT)
    .filter(([, angulo]) => !cobertos.has(angulo))
    .map(([slot]) => Number(slot));

  return [...new Set([...declarado, ...derivado])].sort((a, b) => a - b);
}

function parseArtDirectionJson(content: string): ArtDirection {
  const cleaned = content.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("Resposta do diretor de arte nao contem JSON valido");
    return JSON.parse(match[0]);
  }
}

// Palavras da copy que em portugues SEMPRE levam cedilha/til e vieram sem:
// "-cao/-coes/-sao/-soes" ("liberacao", "precisao", "articulacoes"). Sinal forte e
// sem falso positivo pratico - diferente de "facil"/"pais", que podem estar certos
// sem acento dependendo do sentido. So olha os campos que viram texto na imagem.
export function copySemAcento(ad: ArtDirection): string[] {
  const campos = [
    ad.img2_specs?.headline,
    ad.img2_specs?.subheadline,
    ...(ad.img2_specs?.itens ?? []).flatMap((i) => [i?.titulo, i?.descricao]),
    ...(ad.img2_specs?.beneficios_rodape ?? []),
    ad.img3_avaliacoes?.headline,
    ad.img3_avaliacoes?.subheadline,
    ...(ad.img3_avaliacoes?.cards ?? []).map((c) => c?.texto),
    ...(ad.img3_avaliacoes?.beneficios_rodape ?? []),
  ];
  const texto = campos.filter(Boolean).join(" ");
  return [...new Set(texto.match(/\b[a-z]+(?:cao|coes|sao|soes)\b/gi) ?? [])];
}
