// Logica compartilhada de geracao de imagem com Codex (image_gen), usada pelo
// prototipo (codex-image-prototype.mjs) e pelo robo (codex-image-robot.mjs).
// Fonte unica dos prompts das 4 imagens do conjunto.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

// Le um arquivo de conhecimento (.md) da pasta scripts/, se existir.
function readKnowledge(name) {
  try { return readFileSync(join(SCRIPT_DIR, name), "utf8").trim(); } catch { return ""; }
}

// Extrai os 4 modelos JSON por imagem do arquivo modelos-json.md (a mesma fonte
// que o agente GPT do cliente usa). Mapeia por numero da imagem (1..4).
function loadJsonModels() {
  const md = readKnowledge("modelos-json.md");
  const models = {};
  if (!md) return models;
  const re = /##\s*JSON[^\n]*Imagem\s*(\d)[\s\S]*?```json\s*([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(md))) models[m[1]] = m[2].trim();
  return models;
}
const JSON_MODELS = loadJsonModels();

// BASE DE CONHECIMENTO (mesma do agente GPT do cliente): o robo carrega os .md
// reais e injeta no prompt, pra o Codex ANALISAR e DECIDIR a direcao de arte por
// produto - em vez de regras fixas/parafraseadas. Arquivos que decidem a estrategia
// e o estilo por produto/categoria/caso. (modelos-json entra por imagem; copy so
// nas imagens com texto.)
// Resumo destilado dos 5 arquivos (analise/categorias/direcao-de-cena/casos/
// personas) - mantem toda a decisao visual e corta o fluxo de chat do agente,
// que o robo nao usa. Os .md originais ficam no repo para referencia/reversao.
const KNOWLEDGE = readKnowledge("base-conhecimento-resumo.md");
// Copy visual; o checklist-qualidade saiu (sobrepoe regras ja embutidas).
const COPY_KNOWLEDGE = readKnowledge("arquivo-6-copy-visual.md");

// Blocos compartilhados por todas as imagens.
export const FIDELITY = [
  "Fidelidade obrigatoria ao produto (o produto das fotos e a referencia ABSOLUTA):",
  "- Mantenha exatamente o mesmo produto da(s) foto(s): mesma cor, formato, proporcao, material, textura, acabamento, embalagem, rotulo, tampa, acessorios reais e a mesma quantidade de itens.",
  "- Nao redesenhar, nao deformar, nao trocar cor, nao alterar rotulo, nao criar nova versao/variacao, nao criar logotipo falso e nao adicionar acessorios inexistentes.",
  "- Nao inventar informacoes tecnicas, medidas, textos ou funcionalidades que nao estejam na descricao.",
].join("\n");

// Palavras/elementos proibidos em qualquer texto da imagem (copy visual).
export const FORBIDDEN_COPY = [
  "Proibido em qualquer texto/elemento da imagem:",
  "- Preco, R$, $, desconto, % OFF, 'De/Por', frete gratis, brinde, oferta, promocao, 'so hoje', 'imperdivel', 'estoque limitado'.",
  "- 'Numero 1 do Brasil', 'aprovado por especialistas', 'resultado garantido', cura/trata/elimina.",
  "- Selo promocional, carimbo de oferta, qualquer informacao que nao veio da descricao.",
].join("\n");

export const COMMON_RULES = [
  "Regras gerais:",
  "- UMA unica imagem em formato 1:1 (quadrada). NUNCA juntar varias imagens: sem montagem, colagem, grade, carrossel, painel ou quatro quadrantes.",
  "- O PRODUTO e sempre uma fotografia fotorrealista (high detail, sharp focus, lente 50mm, sem distorcao). Os graficos/textos ao redor sao DESIGN profissional (infografico de e-commerce), nao pintura nem ilustracao.",
  "- Produto e o protagonista absoluto; hierarquia visual produto -> contexto -> texto.",
  "- Sem pessoas, rostos ou partes do corpo (exceto maos em contexto funcional, sem rosto). Sem logos de outras marcas nem produtos concorrentes.",
  "- Gere a imagem chamando o $imagegen UMA vez e PARE. NAO rode comandos de shell, NAO copie/mova/valide/liste arquivos, NAO explore o projeto, NAO escreva codigo - sua unica tarefa e gerar a imagem. O PNG ja fica salvo automaticamente.",
].join("\n");

// Estilo visual premium (imagens com grafismo: 2 e 3). Espelha o padrao de
// criativos do cliente (infografico de marketplace nivel agencia).
export const BRAND_STYLE = [
  "Estilo visual (infografico PREMIUM de marketplace, NIVEL AGENCIA - parece feito por designer, NAO um render simples):",
  "ADAPTE TUDO ao produto DESTA foto/descricao. Os exemplos abaixo sao CONDICIONAIS por categoria - aplique so o que combina com ESTE produto. Um eletronico, ferramenta, automotivo, cosmetico ou alimento NAO leva fonte divertida 3D, fundo de selva nem tronco de madeira: use um estilo serio/limpo/elegante coerente. So produtos infantis/ludicos levam o estilo divertido e colorido.",
  "- FUNDO TEMATICO IMERSIVO e RICO (com profundidade/bokeh), nao chapado nem vazio: cena coerente com o mundo do produto (ex.: selva exuberante para infantil de bichos). Os textos/cards ficam sobre PAINEIS de fundo claro solido (cantos arredondados, sombra leve) para legibilidade total.",
  "- Escolha UMA cor de destaque da identidade da marca/produto e use de forma CONSISTENTE em icones, headline, badges e cards.",
  "- HEADLINE em destaque grande, fonte display bold, em DUAS cores. Para infantil/brinquedo/lazer use fonte DIVERTIDA com efeito 3D / contorno / sombra leve e pequenos detalhes (estrelinhas, brilhos); para eletronicos fonte limpa/tech; moda/cosmetico elegante. + 1 sub-headline curta.",
  "- Itens de beneficio em CARDS arredondados (fundo claro, sombra leve): cada card = icone dentro de um CIRCULO PREENCHIDO + titulo curto em bold + 1 linha de apoio. Para infantil/divertido use circulos COLORIDOS (cores variadas e vivas, um por card); para tech/clean use a cor de destaque. Icones de linha/duotone, nunca emoji.",
  "- Mostre o PRODUTO junto da EMBALAGEM/CAIXA quando o produto tiver caixa (produto em destaque + a caixa real ao lado, fieis a foto), apoiado numa BASE/pedestal do tema (ex.: tronco/disco de madeira para rustico/fazenda/natureza).",
  "- Badges quando fizer sentido E vier da descricao: selo de faixa etaria (ex.: '3+'), fita/ribbon curta (ex.: 'Colecionavel', 'Kit completo', 'Original') - de preferencia com TEXTURA do tema (ex.: placa/fita de madeira para rustico). Sem preco/oferta.",
  "- Aparencia coesa e polida de template profissional; textos perfeitamente legiveis, PT-BR correto, sem erros.",
].join("\n");

// Ambientacao por categoria (resumo de categorias-visuais.md). O agente deduz a
// categoria e aplica a cena/luz/ambiente correspondente.
export const CATEGORY_AMBIANCE = [
  "Ambientacao conforme a categoria deduzida (mantendo legibilidade do texto):",
  "- Infantil/brinquedo: alegre, cores vivas, quarto infantil/brinquedoteca/cenario ludico; foco em diversao, seguranca e durabilidade.",
  "- Eletronicos/acessorios: tech limpo, luz fria, mesa/setup; foco em compatibilidade e funcao.",
  "- Casa e decoracao/utilidades: ambiente acolhedor, luz natural, escala real de uso.",
  "- Cosmetico/saude e beleza: bancada clean premium, sensorial; sem promessa medica.",
  "- Alimentos: mesa/cozinha apetitoso, luz lateral suave. Automotivo: garagem/oficina, tecnico. Pet: ambiente domestico, pet confortavel. Moda: editorial, foco no caimento. Esportes: energia/movimento.",
].join("\n");

const COPY_HINT_SPECS = [
  "Layout e copy desta imagem (especificacoes/beneficios):",
  "- Produto fotografado limpo a DIREITA (mostre todas as unidades reais do kit). Coluna de conteudo a ESQUERDA.",
  "- Topo: 1 headline de BENEFICIO em duas cores (max 6-8 palavras, nomeia o ganho, nao o produto) + 1 sub-headline curta.",
  "- Coluna esquerda: 5 a 7 itens em lista vertical; cada item = icone de linha (cor de destaque) + titulo curto em bold (com a palavra-chave na cor de destaque) + 1 linha de descricao curta em cinza. Use APENAS dados reais da descricao - nao inventar.",
  "- Opcional: faixa inferior com ate 4 beneficios extras (icone + rotulo curto), separados por divisores finos.",
].join("\n");

const COPY_HINT_REVIEWS = [
  "Layout e copy desta imagem (prova social / avaliacoes):",
  "- Topo esquerdo: headline em duas cores no estilo 'Quem comprou' (cinza) + 'recomenda' (cor de destaque) + sub-headline curta.",
  "- Lateral esquerda: 4 cards de avaliacao EMPILHADOS verticalmente. Cada card (fundo branco, cantos arredondados, sombra leve) = circulo de avatar na cor de destaque com as INICIAIS (ex.: M.S., R.A.) + 5 estrelas douradas CHEIAS (sempre 5, nunca menos) + 1-2 frases de avaliacao + um selo verde com check 'Compra verificada'.",
  "- NUNCA rosto, foto de pessoa nem avatar humano - so o circulo com iniciais.",
  "- Faixa inferior: 4 beneficios em icone de linha + rotulo curto (ex.: baixo nivel de ruido, mais economia, resfriamento rapido, qualidade e durabilidade).",
  "- Produto fotografado limpo a DIREITA, em destaque. Avaliacoes positivas, curtas e criveis (sem exagero tipo 'melhor do mundo', sem dado tecnico inventado, sem preco).",
].join("\n");

// As 4 imagens do conjunto (espelha o padrao de criativos do cliente; baseado nos
// arquivos de direcao de cena, copy visual e modelos JSON).
export const IMAGE_SET = [
  {
    key: "1-fundo-branco",
    label: "Foto principal (fundo branco)",
    objective: [
      "Foto principal limpa de e-commerce. Fundo branco puro ou cinza muito claro, sem nenhum elemento adicional.",
      "Produto centralizado ocupando 60% a 80% do quadro. Angulo frontal ou 3/4 frontal (preferido), nunca de baixo (worm view) nem top-down extremo.",
      "Iluminacao softbox frontal/lateral suave, sombra natural e discreta sob o produto, sem reflexo excessivo nem sombra dura. Foco nitido em TODO o produto (sem desfoque).",
      "SEM texto, sem selo, sem grafismo. Mostrar apenas os itens reais do kit.",
    ].join(" "),
  },
  {
    key: "2-especificacoes",
    label: "Especificacoes e beneficios",
    withGraphics: true,
    objective: [
      "Imagem de especificacoes e beneficios, layout de DUAS colunas (conteudo a esquerda, produto a direita). Produto ocupando ~45% do quadro, foto limpa e nitida.",
      COPY_HINT_SPECS,
    ].join("\n"),
  },
  {
    key: "3-avaliacoes",
    label: "Prova social (avaliacoes)",
    withGraphics: true,
    objective: [
      "Imagem de prova social com cards de avaliacao empilhados a esquerda e o produto em destaque a direita (~45% do quadro).",
      COPY_HINT_REVIEWS,
    ].join("\n"),
  },
  {
    key: "4-ambientada",
    label: "Foto ambientada (lifestyle, produto EM USO)",
    objective: [
      "Foto ambientada fotorrealista do produto EM USO num ambiente real coerente (sem aparencia de montagem): mostre o produto sendo de fato USADO/em funcionamento na cena (ligado, instalado, manuseado, com o conteudo em uso), nao apenas parado decorando.",
      "O produto e o protagonista da cena de uso, ocupando 45% a 70% do quadro, em ESCALA REAL e proporcional aos objetos proximos (use objeto de referencia de escala quando ajudar: copo, celular, mao em contexto funcional - sem rosto). Nunca gigante, nunca minusculo, nao deformar.",
      "Angulo 3/4 frontal, lente 50mm, luz natural (janela lateral/luz do dia) ou estudio suave coerente, sombras realistas, fundo com desfoque suave (bokeh leve) que situa o uso.",
      "Ambiente complementar a cor do produto (ex.: produto branco -> NAO usar fundo branco). Elementos de apoio discretos e fora de foco que reforcam o contexto de uso, sem disputar atencao, sem logos de outras marcas, sem rostos.",
      "SEM texto. Manter embalagem, rotulo, cor, textura, formato e proporcao 100% fieis a foto original.",
    ].join(" "),
  },
];

// Formata uma cor do brief ("nome (#hex)").
function fmtColor(c) {
  if (!c) return "";
  const nome = (c.nome || "").trim();
  const hex = (c.hex || "").trim();
  return [nome, hex && `(${hex})`].filter(Boolean).join(" ");
}

// Converte o BRIEF do diretor de arte (decidido por IA, compartilhado pelas 4
// imagens) no bloco de instrucao desta imagem. Esse e o pulo do gato da
// CONSISTENCIA: a cor/tema/tipografia ja vem TRAVADA do diretor, entao as 4 saem
// com a mesma identidade em vez de cada Codex redecidir e destoar.
function renderArtDirection(ad, img) {
  if (!ad || typeof ad !== "object") return "";
  const lines = [
    "IDENTIDADE VISUAL FIXA DESTE CONJUNTO (decidida pelo diretor de arte; aplique IGUAL nas 4 imagens, NAO redecida cor nem tema):",
    ad.categoria && `- Categoria: ${ad.categoria}`,
    ad.dna_visual && `- DNA visual: ${ad.dna_visual}`,
    (ad.cor_destaque || ad.cor_secundaria || ad.neutro) &&
      `- Paleta TRAVADA -> destaque: ${fmtColor(ad.cor_destaque) || "n/d"}; secundaria: ${fmtColor(ad.cor_secundaria) || "n/d"}; neutro: ${fmtColor(ad.neutro) || "n/d"}. Use EXATAMENTE estas cores em headlines, icones, cards e badges. NUNCA introduza outra cor de destaque.`,
    ad.tema_mundo && `- Tema/mundo (fundo das imagens com grafismo): ${ad.tema_mundo}`,
    ad.tipografia && `- Tipografia: ${ad.tipografia}`,
    ad.tom_de_voz && `- Tom de voz da copy: ${ad.tom_de_voz}`,
  ].filter(Boolean);

  // Bloco de copy especifico desta imagem (textos ja escritos pelo diretor).
  if (img.key === "2-especificacoes" && ad.img2_specs) {
    const s = ad.img2_specs;
    lines.push("", "COPY DESTA IMAGEM (use ESTES textos em PT-BR; nao invente outros nem mude os numeros):");
    if (s.headline) lines.push(`- Headline (em duas cores da paleta): ${s.headline}`);
    if (s.subheadline) lines.push(`- Sub-headline: ${s.subheadline}`);
    const itens = Array.isArray(s.itens) ? s.itens.filter((i) => i && (i.titulo || i.descricao)) : [];
    if (itens.length) {
      lines.push("- Itens (icone de linha na cor de destaque + titulo bold + 1 linha de apoio):");
      for (const i of itens) lines.push(`  • ${[i.titulo, i.descricao].filter(Boolean).join(" — ")}`);
    }
    if (Array.isArray(s.beneficios_rodape) && s.beneficios_rodape.length) {
      lines.push(`- Faixa inferior de beneficios: ${s.beneficios_rodape.join(" | ")}`);
    }
  } else if (img.key === "3-avaliacoes" && ad.img3_avaliacoes) {
    const r = ad.img3_avaliacoes;
    lines.push("", "COPY DESTA IMAGEM (use ESTES textos; cards empilhados, sempre 5 estrelas cheias, avatar so com iniciais):");
    if (r.headline) lines.push(`- Headline (em duas cores da paleta): ${r.headline}`);
    if (r.subheadline) lines.push(`- Sub-headline: ${r.subheadline}`);
    const cards = Array.isArray(r.cards) ? r.cards.filter((c) => c && c.texto) : [];
    if (cards.length) {
      lines.push("- Cards de avaliacao:");
      for (const c of cards) lines.push(`  • ${c.iniciais ? `[${c.iniciais}] ` : ""}${c.texto}`);
    }
    if (Array.isArray(r.beneficios_rodape) && r.beneficios_rodape.length) {
      lines.push(`- Faixa inferior de beneficios: ${r.beneficios_rodape.join(" | ")}`);
    }
  } else if (img.key === "4-ambientada" && ad.img4_ambiente) {
    const a = ad.img4_ambiente;
    lines.push("", "CENA DE USO DESTA IMAGEM (foto ambientada, produto SENDO USADO):");
    if (a.cena) lines.push(`- Ambiente: ${a.cena}`);
    if (a.uso) lines.push(`- Uso a mostrar (produto em funcionamento/acao): ${a.uso}`);
    if (a.luz) lines.push(`- Luz: ${a.luz}`);
    if (a.escala) lines.push(`- Escala/referencia: ${a.escala}`);
  } else if (img.key === "1-fundo-branco" && ad.img1_fundo) {
    lines.push("", `Foco da foto principal: ${ad.img1_fundo}`);
  }
  return lines.join("\n");
}

// Monta o prompt completo de uma das imagens do conjunto.
// Se `artDirection` (brief do diretor) for passado, a identidade visual ja vem
// TRAVADA: o Codex nao recebe a base de conhecimento inteira (o diretor ja
// analisou e decidiu) - so segue o brief. Isso garante consistencia entre as 4
// imagens E derruba muito a entrada de tokens. Sem brief, cai no modo antigo
// (cada imagem decide pela base) - compat.
export function buildPrompt(img, { title = "Produto", desc = "", imageCount = 1, artDirection = null, correction = "" } = {}) {
  const imageNum = String(img.key).charAt(0); // "1".."4"
  const isGraphics = Boolean(img.withGraphics);
  const hasBrief = artDirection && typeof artDirection === "object";

  // Mini-prompt de correcao (quando o revisor rejeitou a versao anterior deste
  // slot e escreveu o motivo). Prioridade maxima, mantendo fidelidade + identidade.
  const correctionBlock = String(correction || "").trim()
    ? [
        "CORRECAO PEDIDA PELO REVISOR (PRIORIDADE MAXIMA): a versao anterior desta imagem foi REJEITADA. Gere uma NOVA versao corrigindo exatamente o que o revisor apontou, mantendo a fidelidade ao produto e a mesma identidade visual do conjunto:",
        `\"${String(correction).trim()}\"`,
        "",
      ].join("\n")
    : "";

  const jsonModel = JSON_MODELS[imageNum];
  const modelBlock = jsonModel
    ? [
        "ESPECIFICACAO EXATA DESTA IMAGEM (siga este modelo do cliente fielmente).",
        "Os campos sao INSTRUCOES: onde descrevem um texto (ex.: 'Headline curta destacando o beneficio'), ESCREVA o texto real em PT-BR a partir da descricao do produto - NAO copie a instrucao literalmente. Onde ja ha exemplos (ex.: avaliacoes), use-os ou crie equivalentes no mesmo tom.",
        "```json",
        jsonModel,
        "```",
        "",
      ]
    : [];

  // ----- Modo COM diretor de arte: identidade travada, sem base de conhecimento -----
  if (hasBrief) {
    const header = isGraphics
      ? "Voce e um designer profissional de criativos para marketplace. A direcao de arte JA foi decidida (abaixo) e e a MESMA das outras 3 imagens do conjunto. NAO redecida cor, tema nem estilo: APLIQUE o brief fielmente nesta imagem, com layout de infografico nivel agencia. Use o proprio logo/marca do produto da embalagem; nao inventar marcas de terceiros."
      : "Voce e um fotografo de produto profissional para marketplace. Gere UMA foto fotorrealista do produto, 100% fiel a(s) foto(s) de referencia, seguindo a direcao de arte ja decidida (abaixo) - a mesma das outras imagens do conjunto.";
    return [
      ...(correctionBlock ? [correctionBlock] : []),
      header,
      "",
      renderArtDirection(artDirection, img),
      "",
      `Objetivo desta imagem (${img.label}):`,
      img.objective,
      "",
      ...(isGraphics ? [BRAND_STYLE, ""] : []),
      ...modelBlock,
      FIDELITY,
      "",
      COMMON_RULES,
      "",
      FORBIDDEN_COPY,
      "",
      `Titulo do produto: ${title}`,
      "Descricao / informacoes (unica fonte de dados reais):",
      desc || "Nao informada",
      "",
      `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto (cor, formato, rotulo, quantidade).`,
    ].join("\n");
  }

  // ----- Modo antigo (sem diretor): cada imagem decide pela base de conhecimento -----
  // So as imagens COM grafismo (2 e 3) precisam da base completa; as fotos puras
  // (1 e 4) economizam ~25k chars. A #4 recebe so a ambientacao compacta.
  const header = isGraphics
    ? [
        "Voce e um Agente Profissional de Criativos para Marketplace, especialista em imagens de alta conversao para Mercado Livre/Shopee/Amazon.",
        "Use a BASE DE CONHECIMENTO abaixo (a mesma do agente original) para ANALISAR este produto pela foto + descricao e DECIDIR a direcao de arte ESPECIFICA dele: tipo de compra, categoria, DNA visual, cor de destaque da marca, TEMA/mundo do produto, beneficios, objecoes, personas, cena/composicao e copy. A base e CONDICIONAL: aplique so o que combina com ESTE produto (um eletronico/ferramenta/cosmetico NAO leva estilo de brinquedo). Use o proprio logo/marca do produto da embalagem; nao inventar marcas de terceiros. Depois gere ESTA imagem aplicando a sua analise.",
        "",
        "===== BASE DE CONHECIMENTO (use para decidir, nao copie literalmente) =====",
        KNOWLEDGE,
        ...(COPY_KNOWLEDGE ? ["\n=====\n", COPY_KNOWLEDGE] : []),
        "===== FIM DA BASE DE CONHECIMENTO =====",
        "",
      ]
    : [
        "Voce e um fotografo de produto profissional para marketplace. Gere UMA foto fotorrealista do produto, 100% fiel a(s) foto(s) de referencia.",
        "Analise pela foto o tipo de produto e escolha luz, cena e composicao coerentes com a categoria dele. Siga o objetivo abaixo.",
        "",
      ];
  return [
    ...(correctionBlock ? [correctionBlock] : []),
    ...header,
    `Objetivo desta imagem (${img.label}):`,
    img.objective,
    "",
    ...(isGraphics ? [BRAND_STYLE, ""] : []),
    ...(img.key === "4-ambientada" ? [CATEGORY_AMBIANCE, ""] : []),
    ...modelBlock,
    FIDELITY,
    "",
    COMMON_RULES,
    "",
    FORBIDDEN_COPY,
    "",
    `Titulo do produto: ${title}`,
    "Descricao / informacoes (unica fonte de dados reais):",
    desc || "Nao informada",
    "",
    `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto.`,
  ].join("\n");
}

// Diretorios onde o Codex costuma salvar imagens geradas.
export function generatedImageDirs() {
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  return [join(home, "generated_images"), home];
}

export function listPngs(dir, sinceMs, acc = []) {
  if (!existsSync(dir)) return acc;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const p = join(dir, e.name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (e.isDirectory()) {
      if (dir.includes("generated_images") || e.name === "generated_images") listPngs(p, sinceMs, acc);
    } else if (/\.png$/i.test(e.name) && st.mtimeMs >= sinceMs) {
      acc.push({ path: p, mtimeMs: st.mtimeMs });
    }
  }
  return acc;
}

// Le a sessao do Codex mais nova (criada pela ultima geracao) e extrai os tokens
// gastos e o estado dos limites de taxa. Cada `codex exec` cria sua propria
// sessao, entao o total_token_usage dela e o custo daquela geracao.
export function latestSessionUsage(sinceMs) {
  const dir = join(process.env.CODEX_HOME || join(homedir(), ".codex"), "sessions");
  if (!existsSync(dir)) return null;
  let newest = null;
  (function walk(d) {
    let entries = [];
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".jsonl")) {
        try {
          const m = statSync(p).mtimeMs;
          if (m >= sinceMs && (!newest || m > newest.m)) newest = { p, m };
        } catch { /* ignora */ }
      }
    }
  })(dir);
  if (!newest) return null;

  let usage = null;
  let rate = null;
  try {
    for (const line of readFileSync(newest.p, "utf8").split("\n")) {
      if (!line) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (ev?.payload?.type === "token_count" && ev.payload.info?.total_token_usage) {
        usage = ev.payload.info.total_token_usage;
        if (ev.payload.rate_limits) rate = ev.payload.rate_limits;
      }
    }
  } catch { /* ignora */ }
  if (!usage) return null;
  return {
    tokens: {
      total: usage.total_tokens || 0,
      input: usage.input_tokens || 0,
      output: usage.output_tokens || 0,
    },
    rateLimits: rate,
  };
}

// Roda o Codex para gerar UMA imagem e devolve o caminho do PNG mais novo + uso.
// O prompt vai pelo stdin (a flag --image e variadica e engoliria o prompt).
//
// IMPORTANTE p/ custo: gerar imagem NAO precisa de raciocinio pesado (a qualidade
// vem do modelo de imagem + prompt). Forcamos reasoning BAIXO e sem resumo de
// raciocinio, o que derruba MUITO o gasto de tokens vs. o "high" padrao. Ajuste
// com CODEX_REASONING (minimal|low|medium|high).
export function runCodexImage({
  images,
  prompt,
  codexBin = process.env.CODEX_BIN || "codex",
  codexExtra = [
    "--dangerously-bypass-approvals-and-sandbox",
    "-c", `model_reasoning_effort="${process.env.CODEX_REASONING || "low"}"`,
    "-c", 'model_reasoning_summary="none"',
  ],
} = {}) {
  const startMs = Date.now() - 2000; // margem
  // Resolve as fotos pra caminho ABSOLUTO (vamos rodar o Codex em outra pasta).
  const absImages = images.map((p) => resolve(p));
  // Roda numa PASTA TEMPORARIA VAZIA: sem isso, o Codex roda dentro do repo,
  // carrega o contexto do projeto (AGENTS.md, arquivos) e fica explorando/rodando
  // shell - o que estourava a ENTRADA de tokens (~122k por imagem). Numa pasta
  // vazia ele so gera a imagem. O PNG e salvo em ~/.codex/generated_images.
  const workDir = mkdtempSync(join(tmpdir(), "codex-img-"));
  // Captura o stdout (pipe) para detectar RECUSA DE SEGURANCA da OpenAI (produtos
  // com personagem/marca licenciada - Harry Potter, Disney, etc. - sao bloqueados).
  // Ainda imprimimos o output, so que ao final (spawnSync ja bloqueia ate terminar).
  // stderr tambem em PIPE: o erro de SESSAO REVOGADA (token_revoked etc.) sai nele.
  const res = spawnSync(codexBin, ["exec", ...codexExtra, "--image", ...absImages], {
    input: prompt,
    stdio: ["pipe", "pipe", "pipe"],
    encoding: "utf8",
    cwd: workDir,
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  if (res.error) return { ok: false, error: res.error.message };

  const combined = String(res.stdout || "") + "\n" + String(res.stderr || "");
  // Sessao do Codex/ChatGPT revogada -> NAO adianta tentar de novo (precisa relogar).
  if (/token_revoked|refresh_token_invalidated|invalidated oauth token|refresh token was revoked|session has ended|log ?out and sign ?in again/i.test(combined)) {
    return { ok: false, authError: true, error: "Sessao do Codex expirou/foi revogada - rode 'codex login' de novo no PC do robo." };
  }

  let found = [];
  for (const dir of generatedImageDirs()) found = found.concat(listPngs(dir, startMs));
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (!found.length) {
    // A OpenAI recusou a geracao (politica de conteudo)? Frases tipicas do Codex.
    const blocked = /(rejeitad[ao]|bloquead[ao]).{0,40}seguran|sistema de seguran|n[ãa]o consegui gerar a imagem|rejected by.{0,30}(safety|policy)|content[\s_-]?policy|pol[íi]tica de conte[úu]do/i.test(combined);
    return {
      ok: false,
      blocked,
      error: blocked
        ? "Recusado pela politica de conteudo da OpenAI (produto licenciado/marca registrada)."
        : "nenhum PNG novo encontrado (image_gen pode nao ter rodado)",
    };
  }
  return { ok: true, path: found[0].path, usage: latestSessionUsage(startMs) };
}
