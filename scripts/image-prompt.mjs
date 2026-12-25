// Construcao de prompts para as 4 imagens do conjunto de marketplace.
// Fonte unica compartilhada pelo worker Codex (codex-image-lib.mjs) e pelo
// worker de servidor (openai-image-worker.mjs). Sem dependencia de execucao.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FURNITURE_IMAGE_SET, buildFurniturePrompt } from "./furniture-image-set.mjs";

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
  "- Reproduza o LOGOTIPO, a MARCA, o ROTULO e a EMBALAGEM exatamente como aparecem na foto de referencia anexada: mesmas letras, cores, simbolos e formas.",
  "- E PROIBIDO criar, redesenhar, estilizar, completar, traduzir ou inventar qualquer logotipo, marca, rotulo ou embalagem. Nao troque a marca, nao gere uma embalagem diferente da referencia.",
  "- Se algum texto ou logo nao estiver legivel na referencia, mantenha-o neutro ou levemente desfocado; NUNCA invente um novo logotipo, marca ou embalagem.",
  // Caso real: plugue eletrico (2P+T) saiu com os pinos em fileira reta em vez do
  // arranjo real (offset, tamanhos diferentes), e uma lampada saiu com o lado de
  // rosca invertido. O gerador SIMPLIFICA peca de encaixe (conta menos pino,
  // alinha o que era desalinhado, espelha o lado que entra) em vez de copiar
  // exatamente - e o produto fica errado de um jeito que ninguem compraria.
  "- PECA DE ENCAIXE (pino de plugue/tomada, rosca de lampada/parafuso, conector, terminal, dente de engrenagem): copie da referencia o NUMERO exato de pinos/contatos, o formato e comprimento de cada um, e a disposicao espacial exata entre eles (inclusive quando NAO sao alinhados/simetricos - nao 'corrija' pra uma fileira reta). Mantenha o lado que efetivamente ENCAIXA/ROSQUEIA apontando pro mesmo lado da peca que na referencia - nunca espelhe, inverta ou gire essa extremidade pro lado errado.",
  "- O QUE NAO APARECE NA FOTO NAO EXISTE NA IMAGEM: se a caixa, o sache, o blister, a cartela, o manual, o cabo, o carregador, o suporte ou qualquer acessorio nao estiver na referencia, ele NAO pode aparecer. Nao complete o kit pelo que a categoria costuma trazer nem pelo que a descricao lista - a descricao serve pro TEXTO, a foto e que manda no que aparece.",
  "- Nao inventar informacoes tecnicas, medidas, textos ou funcionalidades que nao estejam na descricao.",
  "- Fidelidade e de PRODUTO (cor, forma, material, rotulo, logo, proporcao), NUNCA de enquadramento: siga o angulo indicado no objetivo desta imagem, mas NAO reproduza o recorte, a distancia, a inclinacao nem a pose da foto de referencia. As 4 imagens deste conjunto NUNCA podem sair com o mesmo enquadramento entre si.",
  // A foto de estudio do anuncio costuma mostrar o produto flutuando/girado (o mouse
  // do M170 aparece deitado de lado, sem apoio). Sem esta regra o gerador trata a pose
  // como parte do produto e "planta" o objeto na cena naquela posicao - saiu um mouse
  // equilibrado no bico em cima de uma mesa (caso real 10534, 2026-08-20).
  "- A foto de referencia diz QUAL FACE do produto voce esta vendo, NAO como ele se apoia. Foto de estudio costuma mostrar o produto flutuando, inclinado ou girado: isso e convencao fotografica, nao a posicao real do objeto. Na cena, o produto fica na sua POSICAO NATURAL DE REPOUSO, apoiado pela base que ele realmente usa (mouse deitado sobre a mesa, garrafa em pe, tenis com o solado no chao), respeitando a gravidade. E PROIBIDO deixar o produto equilibrado no bico, de ponta-cabeca, de lado ou flutuando so porque a referencia estava assim.",
  // Objeto CHATO (painel, luminaria de embutir/sobrepor, quadro, espelho) nao tem
  // uma pose "em pe" intuitiva como mouse/garrafa/tenis - quando o layout pede
  // "perspectiva 3/4 inclinado" sem apoio visivel na cena, o gerador nao sabe
  // resolver e deixa o objeto suspenso torto no ar (caso real: painel de LED
  // flutuando numa cena de ambiente, 2026-09-03).
  "- Produto CHATO/PLANO (painel de LED, luminaria de embutir ou sobrepor, quadro, espelho, azulejo): a posicao natural de repouso e DEITADO com a face voltada pra camera, reto ou no maximo levemente inclinado SE houver uma superficie real da cena apoiando-o (mesa, chao, parede). PROIBIDO deixa-lo suspenso no ar, tombado ou em perspectiva acentuada sem nenhum apoio visivel - isso vale mais que qualquer 'perspectiva 3/4' ou 'inclinado' pedido no layout.",
].join("\n");

// Modo SEM ESTAMPA (ProductReview.plainPrintMode). Peca com estampa de marca
// licenciada (Minnie, Snoopy, Simpsons): a OpenAI recusa a geracao inteira por
// politica de conteudo, e o produto ficava sem nenhuma foto. Aqui a IA gera a
// MESMA peca com a area da estampa LISA - o operador compoe a arte real por cima
// (Canva) ou publica com aviso de foto ilustrativa.
//
// Entra DEPOIS do FIDELITY de proposito: o FIDELITY manda reproduzir logo e
// estampa exatamente como na referencia, e o header do modo com brief repete
// isso. Regra generica longe perde pra instrucao especifica perto - a excecao so
// vence se vier colada, e por isso ela se declara sobrepondo o bloco anterior.
export const PLAIN_PRINT = [
  "EXCECAO DE ESTAMPA (SOBREPOE o bloco de fidelidade acima APENAS no que diz respeito a estampa/personagem):",
  "- A estampa desta peca e de MARCA LICENCIADA e NAO pode ser desenhada. Gere a peca com a area da estampa COMPLETAMENTE LISA, na cor lisa do tecido daquela area.",
  "- Isso vale para personagem, desenho, mascote, logotipo, escrita, numero e qualquer arte aplicada na peca.",
  "- NAO substitua por outra arte: nada de coracao, estrela, bolinha, flor, listra nem estampa 'parecida' inventada pra preencher o vazio. Area lisa e o resultado CERTO, nao um erro.",
  "- Grafismo que faz parte da MALHA e nao da arte licenciada continua igual ao da referencia: poa, listra, xadrez, textura do tecido, vies, recorte e costura.",
  "- Todo o RESTO da peca continua 100% fiel a referencia: modelagem, cor, recortes, alcas, barra, botao, elastico, proporcao e caimento.",
  "- Nao escreva na imagem nenhum aviso do tipo 'sem estampa', 'ilustrativo' ou 'imagem meramente ilustrativa' - a peca simplesmente sai lisa.",
].join("\n");

// ---------------------------------------------------------------------------
// Contorno da recusa por CONTEUDO SENSIVEL (safety_violations=[sexual]). A
// OpenAI dispara isso em camisola/moda intima adulta mesmo com moderation=low,
// que ja e o nivel menos restritivo que a API oferece - nao existe alavanca de
// configuracao sobrando, o contorno tem que ser na CENA.
//
// O filtro e probabilistico e depende do prompt, nao so da foto anexada: no
// Shop do Pijama (2026-08-31) a MESMA foto de referencia gerou 3 slots com
// sucesso e foi recusada no 4o. Quem mais cai e a 4-ambientada, que empilha
// modelo adulta + peca de dormir + cama + quarto num quadro so.
// ---------------------------------------------------------------------------

// Nivel 1: mantem a modelo, tira o que empilha conotacao na cena.
export const SCENE_NEUTRAL = [
  "CENA NEUTRA (SOBREPOE o ambiente e a pose pedidos acima; a peca e a modelagem continuam iguais):",
  "- Esta e uma peca de dormir/intima fotografada para CATALOGO DE VAREJO. A cena tem que ler como vitrine de loja, nunca como cena de quarto.",
  "- PROIBIDO na imagem: cama, colchao, lencol, edredom, travesseiro, criado-mudo, dossel, quarto de dormir e luz de abajur/noturna.",
  "- A modelo aparece EM PE, postura neutra e ereta de catalogo. PROIBIDO deitada, reclinada, sentada na cama, agachada, de joelhos, se espreguicando, arqueando as costas ou com a mao no corpo.",
  "- Enquadramento aberto mostrando a peca inteira. PROIBIDO close ou recorte em colo, busto, quadril, entrepernas, coxa ou nadegas - o assunto e a roupa, nao o corpo.",
  "- Ambiente claro, neutro e comum: parede lisa de estudio, sala clara, varanda ou provador. Luz de dia, difusa e chapada.",
  "- Nada de clima intimista: sem penumbra, sem luz quente baixa, sem velas, sem cortina fechada, sem espelho de corpo inteiro enquadrando a modelo.",
].join("\n");

// Nivel 2: TROCA A MODELO, nao tira. A fidelidade obrigatoria e do PRODUTO - a
// pessoa que veste nao e o produto. Quando o filtro reclama, o gatilho costuma
// ser o corpo/pose da modelo da referencia, nao a peca; entao trocar a pessoa
// resolve sem perder a foto vestida, que e a que vende. Regra do dono
// (2026-08-31): "mude a modelo dai, nao precisa ser a mesma caso de esse problema".
export const OTHER_MODEL = [
  "OUTRA MODELO (SOBREPOE a fidelidade acima APENAS quanto a PESSOA que veste - a peca continua 100% fiel):",
  "- NAO reproduza a modelo da foto de referencia. Use OUTRA pessoa: outro rosto, outro cabelo, outro tom de pele, outro tipo fisico.",
  "- Mantenha a mesma FAIXA ETARIA e o mesmo publico do produto (peca infantil veste crianca; peca adulta veste adulta) - trocar isso descreveria um produto que nao existe.",
  "- Postura de catalogo: em pe, ereta, relaxada, bracos naturais. Nada de pose deitada, reclinada, sentada na cama, agachada, de joelhos ou com a mao no corpo.",
  "- Enquadramento aberto, a peca inteira no quadro. PROIBIDO close ou recorte em colo, busto, quadril, entrepernas, coxa ou nadegas.",
  "- A PECA nao muda em nada: modelagem, cor, estampa, recortes, alcas, barra, botao, elastico e caimento continuam iguais aos da referencia.",
].join("\n");

// Nivel 3: ultimo degrau antes de desistir. ABRE EXCECAO a regra do conjunto
// roupa ("a peca aparece vestida por um modelo, nunca sozinha"): melhor um
// produto com foto de manequim invisivel do que um produto sem foto nenhuma.
// Decisao do dono, 2026-08-31.
export const NO_MODEL = [
  "SEM PESSOA NA IMAGEM (SOBREPOE qualquer instrucao acima que peca modelo, pessoa, crianca ou corpo vestindo a peca):",
  "- Fotografe a peca SOZINHA, em MANEQUIM INVISIVEL (ghost mannequin): a roupa mantem o volume e o caimento de quando esta vestida, mas nao ha ninguem dentro dela.",
  "- PROIBIDO qualquer pessoa, rosto, cabelo, maos, pes, pernas, silhueta ou parte de corpo humano no quadro.",
  "- PROIBIDO cabide, arara, gancho, suporte visivel e peca dobrada ou estendida na mesa - o manequim invisivel e o formato certo.",
  "- Modelagem, cor, estampa, recortes, alcas, barra, botao e proporcao continuam 100% fieis a foto de referencia.",
].join("\n");

// Palavras/elementos proibidos em qualquer texto da imagem (copy visual).
export const FORBIDDEN_COPY = [
  "Proibido em qualquer texto/elemento da imagem:",
  "- Preco, R$, $, desconto, % OFF, 'De/Por', frete gratis, brinde, oferta, promocao, 'so hoje', 'imperdivel', 'estoque limitado'.",
  "- 'Numero 1 do Brasil', 'aprovado por especialistas', 'resultado garantido', cura/trata/elimina.",
  "- Promessa de LOGISTICA ou de VENDA que nao veio da descricao: 'envio imediato', 'entrega rapida', 'produto original', 'garantia de qualidade', 'kit completo'. Sao afirmacoes sobre a OPERACAO do vendedor, nao sobre o produto - o gerador nao tem como saber se sao verdade. (Caso real: a faixa de rodape saiu com os quatro inventados por precisar preencher 4 espacos.)",
  "- Selo promocional, carimbo de oferta, qualquer informacao que nao veio da descricao.",
].join("\n");

// Regra que SO faz sentido no Codex (agente que chama a tool $imagegen). Para a
// OpenAI Images API isso e ruido e deve ser omitido.
const CODEX_ONLY_RULE =
  "- Gere a imagem chamando o $imagegen UMA vez e PARE. NAO rode comandos de shell, NAO copie/mova/valide/liste arquivos, NAO explore o projeto, NAO escreva codigo - sua unica tarefa e gerar a imagem. O PNG ja fica salvo automaticamente.";

const COMMON_RULES_BASE = [
  "Regras gerais:",
  "- UMA unica imagem em formato 1:1 (quadrada). NUNCA juntar varias imagens: sem montagem, colagem, grade, carrossel, painel ou quatro quadrantes.",
  "- O PRODUTO e sempre uma fotografia fotorrealista (high detail, sharp focus, lente 50mm, sem distorcao). Os graficos/textos ao redor sao DESIGN profissional (infografico de e-commerce), nao pintura nem ilustracao.",
  "- Produto e o protagonista absoluto; hierarquia visual produto -> contexto -> texto.",
  // "sem rosto" sozinho estava PRODUZINDO gente mutilada: pra cumprir a regra o
  // modelo cortava a pessoa em lugar arbitrario e saia perna sem pe, braco solto,
  // tronco sem cabeca (casos reais: moto com piloto sem pe, cena so com um braco).
  // A regra agora diz COMO tirar o rosto - corte natural ou de costas - e proibe
  // explicitamente anatomia incompleta, que era o efeito colateral.
  "- Sem rosto humano visivel. Se a cena precisar de pessoa (produto que so faz sentido em uso, ex.: veiculo, vestuario, ferramenta), mostre-a DE COSTAS, de lado com o rosto fora do quadro, ou cortada num limite natural do enquadramento (na altura do peito/ombro) - nunca um rosto borrado ou apagado.",
  "- ANATOMIA COMPLETA: e PROIBIDO membro cortado no meio, mao ou pe faltando, dedo a mais, braco/perna solto sem corpo, ou pessoa incompleta. Toda parte do corpo que aparecer tem que estar inteira dentro do quadro ou sair dele pela borda, nunca terminar no vazio. Na duvida, mostre MENOS corpo (so as maos em contexto funcional) em vez de um corpo malfeito.",
  "- Sem logos de outras marcas nem produtos concorrentes.",
  // Marca d'agua vem NA FOTO DE REFERENCIA (site do fornecedor, banco de imagem,
  // @ do vendedor) e o bloco FIDELITY manda reproduzir rotulo/logo "exatamente como
  // aparece" - sem esta excecao o gerador copia a marca d'agua pro anuncio.
  "- PROIBIDO marca d'agua, assinatura, @, URL, nome de site, selo de banco de imagem ou qualquer texto sobreposto de terceiro. Se a foto de referencia tiver marca d'agua, ela NAO e parte do produto: gere a imagem SEM ela (nao copie, nao redesenhe, nao substitua por outra).",
];

// `grade` e `comModelo` existem por causa do conjunto roupa: duas regras gerais
// daqui CONTRADIZEM as artes de vestuario dentro do MESMO prompt (o modelo
// obedecia a regra generica e a arte saia igual a do padrao). Ambos default
// false - o conjunto padrao sai byte a byte igual ao de sempre.
export function commonRules(target = "codex", { sceneOnly = false, grade = false, comModelo = false } = {}) {
  let base = COMMON_RULES_BASE;
  if (sceneOnly) {
    base = base.map((line) =>
      line.includes("infografico de e-commerce")
        ? "- O PRODUTO e sempre uma fotografia fotorrealista (high detail, sharp focus, lente 50mm, sem distorcao)."
        : line
    );
  }
  // A grade de cenas de uso E o objetivo da arte: proibir montagem/grade aqui
  // anularia a instrucao principal da imagem.
  if (grade) {
    base = base.map((line) =>
      line.startsWith("- UMA unica imagem")
        ? "- UMA unica imagem em formato 1:1 (quadrada), composta como a grade de cenas descrita no objetivo desta imagem - as cenas fazem parte de UM unico quadro."
        : line
    );
  }
  // Peca de roupa aparece VESTIDA por um modelo, de frente. A regra de ANATOMIA
  // COMPLETA continua valendo - o que sai e so a proibicao de rosto.
  if (comModelo) base = base.filter((line) => !line.startsWith("- Sem rosto humano visivel"));
  return [...base, ...(target === "openai" ? [] : [CODEX_ONLY_RULE])].join("\n");
}

// Estilo visual premium (imagens com grafismo: 2 e 3). Espelha o padrao de
// criativos do cliente (infografico de marketplace nivel agencia).
export const BRAND_STYLE = [
  "Estilo visual (infografico PREMIUM de marketplace, NIVEL AGENCIA - parece feito por designer, NAO um render simples):",
  "PRECEDENCIA: os itens abaixo sao REFERENCIA DE QUALIDADE, nao molde obrigatorio. Onde o layout definido no 'Objetivo desta imagem' disser outra coisa (disposicao dos blocos, formato dos paineis, fundo tematico x limpo), o LAYOUT vence - nao force o padrao daqui.",
  "ADAPTE TUDO ao produto DESTA foto/descricao. Os exemplos abaixo sao CONDICIONAIS por categoria - aplique so o que combina com ESTE produto. Um eletronico, ferramenta, automotivo, cosmetico ou alimento NAO leva fonte divertida 3D, fundo de selva nem tronco de madeira: use um estilo serio/limpo/elegante coerente. So produtos infantis/ludicos levam o estilo divertido e colorido.",
  "- FUNDO TEMATICO IMERSIVO e RICO (com profundidade/bokeh), nao chapado nem vazio: cena coerente com o mundo do produto (ex.: selva exuberante para infantil de bichos). Os textos/cards ficam sobre PAINEIS de fundo claro solido (cantos arredondados, sombra leve) para legibilidade total.",
  "- Escolha UMA cor de destaque da identidade da marca/produto e use de forma CONSISTENTE em icones, headline, badges e cards.",
  "- HEADLINE em destaque grande, fonte display bold, em DUAS cores. Para infantil/brinquedo/lazer use fonte DIVERTIDA com efeito 3D / contorno / sombra leve e pequenos detalhes (estrelinhas, brilhos); para eletronicos fonte limpa/tech; moda/cosmetico elegante. + 1 sub-headline curta.",
  "- Itens de beneficio em CARDS arredondados (fundo claro, sombra leve): cada card = icone dentro de um CIRCULO PREENCHIDO + titulo curto em bold + 1 linha de apoio. Para infantil/divertido use circulos COLORIDOS (cores variadas e vivas, um por card); para tech/clean use a cor de destaque. Icones de linha/duotone, nunca emoji.",
  // "quando o produto tiver caixa" era lido como conhecimento de mundo (todo
  // produto tem caixa) em vez de "quando a caixa esta na foto" - e o modelo
  // desenhava uma embalagem inventada, contradizendo o FIDELITY. Agora a condicao
  // e a foto, nao a existencia teorica da caixa.
  "- Mostre o produto junto da EMBALAGEM/CAIXA APENAS se a caixa aparecer NA FOTO DE REFERENCIA anexada. Se ela nao aparece, NAO desenhe caixa, sache, blister, cartela, rotulo de fundo nem qualquer embalagem - mostre so o produto. E PROIBIDO deduzir a embalagem a partir da categoria do produto ou de como esse tipo de item costuma ser vendido.",
  "- Pode apoiar o produto numa BASE/pedestal do tema (ex.: tronco/disco de madeira para rustico/fazenda/natureza).",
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

// ATENCAO: estes blocos foram SEPARADOS em LAYOUT (onde cada coisa fica) e REGRAS
// (o que vale sempre). Motivo: quando o diretor de arte decide a composicao, o
// bloco de layout daqui CONTRADIZIA a decisao dele dentro do mesmo prompt - e
// vencia, por vir depois e ser mais especifico (caso real: o diretor pediu produto
// a esquerda e cards a direita; estas linhas mandavam o oposto e a imagem saiu
// como elas). Layout so entra quando o diretor NAO decidiu; regras entram sempre.
const COPY_LAYOUT_SPECS = [
  "- Produto fotografado limpo a DIREITA (mostre todas as unidades reais do kit). Coluna de conteudo a ESQUERDA.",
  "- Coluna esquerda: 5 a 7 itens em lista vertical.",
  "- Opcional: faixa inferior com ate 4 beneficios extras, separados por divisores finos.",
].join("\n");

const COPY_RULES_SPECS = [
  "Copy desta imagem (especificacoes/beneficios):",
  "- 1 headline de BENEFICIO em duas cores (max 6-8 palavras, nomeia o ganho, nao o produto) + 1 sub-headline curta.",
  "- Cada item = icone de linha (cor de destaque) + titulo curto em bold (com a palavra-chave na cor de destaque) + 1 linha de descricao curta em cinza. Use APENAS dados reais da descricao - nao inventar.",
  "- Cada rotulo da faixa inferior = icone + rotulo curto, e tem que vir de um dado REAL da descricao. Se nao houver dado pra 4, mostre menos - nunca complete inventando.",
].join("\n");

const COPY_LAYOUT_REVIEWS = [
  "- Topo esquerdo: headline + sub-headline.",
  "- Lateral esquerda: 4 cards de avaliacao EMPILHADOS verticalmente.",
  "- Faixa inferior: ate 4 beneficios em icone de linha + rotulo curto.",
  "- Produto fotografado limpo a DIREITA, em destaque.",
].join("\n");

const COPY_RULES_REVIEWS = [
  "Copy desta imagem (prova social / avaliacoes):",
  "- Headline em duas cores no estilo 'Quem comprou' (cinza) + 'recomenda' (cor de destaque) + sub-headline curta.",
  "- Cada card de avaliacao (fundo claro, cantos arredondados, sombra leve) = circulo de avatar na cor de destaque com as INICIAIS (ex.: M.S., R.A.) + 5 estrelas douradas CHEIAS (sempre 5, nunca menos) + 1-2 frases de avaliacao + um selo verde com check 'Compra verificada'.",
  "- NUNCA rosto, foto de pessoa nem avatar humano - so o circulo com iniciais.",
  "- Cada rotulo da faixa inferior tem que vir de um dado REAL da descricao (spec, item da embalagem, caracteristica citada). Se nao houver dado pra 4, mostre menos - nunca complete com promessa de envio, garantia, originalidade ou 'kit completo'.",
  "- Avaliacoes positivas, curtas e criveis (sem exagero tipo 'melhor do mundo', sem dado tecnico inventado, sem preco).",
].join("\n");

const SCENE_ONLY_OBJECTIVE = [
  "CENA AMBIENTADA premium para card de marketplace (sem texto - o texto sera desenhado por fora; NAO desenhe nenhuma tipografia).",
  "Produto fotografado lindo e nitido a DIREITA do quadro (ocupando ~50-55% da largura, do lado direito), 100% fiel a foto (cor, rotulo, formato, proporcao), bem iluminado e integrado a cena.",
  "FUNDO AMBIENTE RICO e TEMATICO coerente com o mundo do produto (a atmosfera da direcao de arte): um cenario real bonito com PROFUNDIDADE e bokeh suave, elegante/premium - NUNCA um fundo chapado, liso ou vazio.",
  "LADO ESQUERDO do quadro mais CALMO: mantenha a mesma atmosfera, porem levemente desfocada e sem objeto que distraia (ali sera colocado um painel de texto por cima) - a metade esquerda NAO deve ter o produto nem elementos importantes.",
  "PROIBIDO na imagem: qualquer TEXTO, letra, numero, palavra, titulo, icone, card, estrela, selo, badge ou logo. Nada de tipografia.",
  "1:1, fotorrealista, iluminacao bonita e coerente com a categoria do produto. Sem pessoas/rostos.",
].join(" ");

// Substitui a angleRule do slot quando NENHUMA foto de referencia mostra o angulo
// que ele pediria (o diretor de arte informa isso em imagens_sem_angulo_real).
// A API recebe 1 foto so; mandar "mostre o verso" sem nunca ter visto o verso faz
// o modelo FABRICAR uma face do produto que ninguem fotografou - num anuncio isso
// e o comprador vendo algo que pode nao ser o produto. A variedade entre as 4
// imagens passa a vir de enquadramento/distancia/composicao, nao de geometria
// inventada.
export const ANGLE_WITHOUT_REFERENCE = [
  "ANGULO SEM REFERENCIA: nenhuma das fotos anexadas mostra o produto por este lado.",
  "- NAO invente, extrapole nem deduza a face do produto que nao aparece na referencia (traseira, base, laterais ocultas, interior, conectores, textos/gravacoes que voce nao consegue ver). E PROIBIDO desenhar detalhe que voce nao viu.",
  "- Use o angulo QUE EXISTE na foto de referencia e varie por ENQUADRAMENTO: mude a distancia (plano mais fechado ou mais aberto), o corte, a inclinacao leve da camera, a altura e a posicao do produto no quadro.",
  "- A imagem ainda NAO pode ficar igual as outras do conjunto - a diferenca vem do enquadramento e da composicao, nunca de mostrar um lado que voce nao tem como saber.",
].join("\n");

// A mesma regra de pose do FIDELITY, repetida DENTRO do objetivo do slot. Motivo de
// posicao, nao de texto: o objetivo (com a linha de layout do brief, que diz coisas
// como "produto em angulo lateral (foto 2)") entra ANTES do FIDELITY no prompt, e no
// caso real do 10534 o brief venceu - o mouse saiu em pe, e na segunda tentativa o
// modelo ate inventou um pedestal pra justificar a pose. Regra generica longe perde
// pra instrucao especifica perto; esta fica colada no angulo.
export const POSE_APOIADA =
  "APOIO (vale mais que o enquadramento da referencia): o angulo acima e o PONTO DE VISTA DA CAMERA, nao a posicao do objeto. O produto fica APOIADO na sua base real, como ficaria largado na superficie da cena, respeitando a gravidade - para ver o lado, GIRE A CAMERA em volta dele, nunca levante nem tombe o produto. PROIBIDO produto em pe sobre a ponta/bico/lateral, de ponta-cabeca, flutuando, escorado ou sobre suporte/base/pedestal que nao venha na embalagem.";

// Rotulos de rodape que afirmam algo sobre a OPERACAO do vendedor (logistica,
// garantia, procedencia) em vez de sobre o produto. O gerador nao tem como saber
// se sao verdade, entao nao podem ir pra imagem. FORBIDDEN_COPY ja proibia por
// texto, mas perdia pro bloco de copy do brief, que lista os rotulos explicitamente
// (caso real: "Envio Imediato | Produto Original | Garantia de Qualidade | Kit
// Completo", os quatro ausentes da descricao). Filtrar aqui e deterministico e
// funciona ate com brief antigo em cache.
const RODAPE_PROIBIDO = /\b(envio|entrega|frete|despach|garanti|origin|procedenc|autentic|kit completo|qualidade premium|alta durabilidade|satisfa[cç])/i;

export function filtrarRodape(rotulos) {
  if (!Array.isArray(rotulos)) return [];
  return rotulos.filter((r) => typeof r === "string" && r.trim() && !RODAPE_PROIBIDO.test(r));
}

// Duas imagens que apontam pra MESMA foto de referencia nao podem estar mostrando
// angulos diferentes do produto - a segunda esta reusando a foto da primeira e,
// portanto, nao tem referencia do angulo que ela pediria. Vale tambem pro caso mais
// comum de todos: produto com UMA foto so, onde os 4 slots apontam pra ela.
export function reusaReferenciaDeSlotAnterior(mapa, imageNum) {
  if (!mapa || typeof mapa !== "object") return false;
  const atual = Number(mapa[String(imageNum)]);
  if (!Number.isInteger(atual)) return false;
  for (let anterior = 1; anterior < Number(imageNum); anterior++) {
    if (Number(mapa[String(anterior)]) === atual) return true;
  }
  return false;
}

// Peso e dimensao da ficha sao dado de FRETE (peso liquido/bruto, largura, altura,
// profundidade da EMBALAGEM) e NCM/GTIN sao dado FISCAL. O modelo tratava isso como
// beneficio e gerava rotulo do tipo "Apenas 0,12 kg de puro conforto" - e verdade,
// nao vende, e ninguem compra por causa de 120 g.
//
// Nasceu no conjunto ROUPA (2026-08-28) e virou regra de TODO conjunto por decisao
// do dono (2026-09-01): "NUNCA colocar nas fotos informacoes como peso do produto
// que vierem da planilha; NCM e codigo de barras nunca, independente da fonte".
// Fica COLADA no objetivo de cada arte com texto, nao num bloco geral - regra
// especifica vence regra generica (licao das 3 correcoes de prompt de 2026-08-20).
const REGRA_DADO_FICHA = [
  "PROIBIDO usar como argumento de venda: peso (liquido ou bruto), largura, altura, profundidade, medida da embalagem, NCM, SKU, GTIN ou codigo de barras.",
  "Esses campos existem na ficha por causa de frete e nota fiscal, nao sao beneficio do produto - nunca virem headline, rotulo, callout, item de spec, icone ou legenda.",
  "Medida so pode virar texto quando for ESPECIFICACAO DE USO do produto declarada na descricao (ex.: 'capacidade 5 litros', 'rosca 1/2 polegada', 'comprimento do cabo 3 m') - nunca a medida da caixa nem o peso de envio.",
].join(" ");

// As 4 imagens do conjunto (espelha o padrao de criativos do cliente; baseado nos
// arquivos de direcao de cena, copy visual e modelos JSON).
export const IMAGE_SET = [
  {
    key: "1-fundo-branco",
    label: "Foto principal (fundo branco)",
    objective: [
      // "ou cinza muito claro" estava aqui e era exatamente a brecha: o modelo
      // escolhia o cinza e a foto 1 saia com fundo cinza (achado do dono,
      // 2026-09-01). O slot se chama "fundo-branco" - a instrucao tem que dizer
      // a mesma coisa que o nome, sem alternativa.
      "Foto principal limpa de e-commerce. Fundo BRANCO PURO (#FFFFFF), liso e uniforme, ocupando todo o quadro - PROIBIDO cinza, off-white, bege, degrade, vinheta, textura, piso, parede ou mesa. Sem nenhum elemento adicional.",
      "Produto centralizado ocupando 60% a 80% do quadro. Angulo frontal ou 3/4 frontal (preferido), nunca de baixo (worm view) nem top-down extremo.",
      "Iluminacao softbox frontal/lateral suave, sombra natural e discreta sob o produto, sem reflexo excessivo nem sombra dura. Foco nitido em TODO o produto (sem desfoque).",
      "SEM texto, sem selo, sem grafismo. Mostrar apenas os itens reais do kit.",
    ].join(" "),
  },
  {
    key: "2-especificacoes",
    label: "Especificacoes e beneficios",
    withGraphics: true,
    // defaultLayout so vale quando o diretor de arte NAO decidiu a composicao
    // (img2_specs.layout). Era fixo pra todo produto do sistema e por isso as
    // imagens saiam todas iguais - ver buildPrompt.
    defaultLayout: ["Imagem de especificacoes e beneficios, layout de DUAS colunas (conteudo a esquerda, produto a direita). Produto ocupando ~45% do quadro, foto limpa e nitida.", COPY_LAYOUT_SPECS].join("\n"),
    angleRule: "Gire a camera em torno do produto ~90 graus em relacao a foto principal (fundo branco) deste mesmo conjunto: mostre o LADO/LATERAL do produto, NAO o mesmo angulo frontal - proibido repetir o enquadramento da foto principal. E o MESMO objeto fisico fotografado de outro lado (nao um produto diferente): cor, opacidade/transparencia, formato, proporcao e material continuam os mesmos, so muda o ponto de vista da camera.",
    objective: [COPY_RULES_SPECS, REGRA_DADO_FICHA].join(" "),
  },
  {
    key: "3-avaliacoes",
    label: "Prova social (avaliacoes)",
    withGraphics: true,
    defaultLayout: ["Imagem de prova social com cards de avaliacao empilhados a esquerda e o produto em destaque a direita (~45% do quadro).", COPY_LAYOUT_REVIEWS].join("\n"),
    angleRule: "Gire a camera pro lado OPOSTO ao da imagem de especificacoes deste mesmo conjunto (~180 graus de diferenca entre as duas) ou mostre o produto visto de tras - proibido repetir o angulo da foto principal ou da imagem de especificacoes. E o MESMO objeto fisico fotografado de outro lado (nao um produto diferente): cor, opacidade/transparencia, formato, proporcao e material continuam os mesmos, so muda o ponto de vista da camera.",
    objective: [COPY_RULES_REVIEWS, REGRA_DADO_FICHA].join(" "),
  },
  {
    key: "4-ambientada",
    label: "Foto ambientada (lifestyle, produto EM USO)",
    angleRule: "Camera de CIMA (top-down leve, ~30-45 graus olhando pra baixo) OU bem PROXIMA em detalhe de uso - proibido repetir o angulo 3/4 frontal da foto principal deste mesmo conjunto. E o MESMO objeto fisico fotografado de outro lado/altura (nao um produto diferente): cor, opacidade/transparencia, formato, proporcao e material continuam os mesmos, so muda o ponto de vista da camera.",
    objective: [
      "Foto ambientada fotorrealista do produto EM USO num ambiente real coerente (sem aparencia de montagem): mostre o produto sendo de fato USADO/em funcionamento na cena (ligado, instalado, manuseado, com o conteudo em uso), nao apenas parado decorando.",
      "O produto e o protagonista da cena de uso, ocupando 45% a 70% do quadro, em ESCALA REAL e proporcional aos objetos proximos (use objeto de referencia de escala quando ajudar: copo, celular, mao em contexto funcional - sem rosto). Nunca gigante, nunca minusculo, nao deformar.",
      "Lente 50mm, luz natural (janela lateral/luz do dia) ou estudio suave coerente, sombras realistas, fundo com desfoque suave (bokeh leve) que situa o uso.",
      "Ambiente complementar a cor do produto (ex.: produto branco -> NAO usar fundo branco). Elementos de apoio discretos e fora de foco que reforcam o contexto de uso, sem disputar atencao, sem logos de outras marcas, sem rostos.",
      // O "produto EM USO" fazia o modelo INVENTAR o funcionamento quando a
      // descricao nao dizia: embalagem de racao rasgada pelo canto inferior,
      // aparelho operado por um lado que nao abre, tampa que nao existe. O modo
      // de uso real vem de img4_ambiente.uso (secao "Modo de Uso" da descricao);
      // sem esse dado, mostrar em uso SEM abrir/acionar e melhor que inventar.
      "MECANISMO: so mostre a embalagem aberta, a tampa removida, um botao acionado ou o produto montado se a descricao disser COMO isso acontece. Nao deduza por onde abre, por onde liga, como encaixa nem o que tem dentro. Sem esse dado, mostre o produto FECHADO/INTACTO na cena de uso (na bancada, na mao, posicionado no ambiente) - uma cena honesta vale mais que um funcionamento inventado.",
      // Caso real: lampada/refletor com a cena pedindo "mao rosqueando/ajustando"
      // AO MESMO TEMPO que "aceso/energizado" - contraditorio (mao tocando algo
      // aceso e quente), o modelo resolve inventando uma cena tosca (produto
      // flutuando perto de um encaixe generico sem conexao clara).
      "ENERGIA x CONTATO: se o produto e ELETRICO e aparece ACESO/ENERGIZADO/FUNCIONANDO na cena, NENHUMA mao pode estar tocando ou segurando a parte ativa dele ao mesmo tempo - e contraditorio (mao segurando algo aceso/quente) e sai bizarro. Escolha UM momento: OU mao manuseando/instalando o produto AINDA APAGADO (antes de energizar), OU o produto aceso/funcionando sozinho no ambiente sem mao tocando nele (mao de escala, se precisar, fica em outra parte nao energizada: interruptor, fio, suporte, cabo).",
      "SEM texto. Manter embalagem, rotulo, cor, textura, formato e proporcao 100% fieis a foto original.",
    ].join(" "),
  },
];

// ===========================================================================
// Conjunto ROUPA: mesmas 4 chaves do conjunto padrao, artes diferentes.
// As regras aqui vieram de dois testes reais contra uma peca de vestuario
// (2026-08-28): o que faz a arte funcionar e ancorar a seta numa parte REAL da
// peca e nunca escrever atributo que nao se enxerga na foto.
// ===========================================================================
const REGRA_DADO_ROUPA = [
  "REGRA DE DADO (a mais importante): atributo que se ENXERGA na foto (gola, manga, botao, cor, comprimento, barra) pode ser escrito.",
  "Atributo que NAO se enxerga - composicao do tecido, gramatura, medida em cm, quantidade de clientes, nota de avaliacao - so entra se estiver na descricao do produto.",
  "Sem esse dado, o rotulo simplesmente nao existe: NAO invente um pra preencher espaco.",
  REGRA_DADO_FICHA,
  "Tipo de peca, material, estampa, cor, acabamento e faixa de tamanho continuam liberados quando estiverem na descricao.",
].join(" ");

const IMAGE_SET_ROUPA = IMAGE_SET.map((img) => {
  if (img.key === "1-fundo-branco") {
    return {
      ...img,
      label: "Foto principal com modelo (roupa)",
      objective: [
        "Foto principal de e-commerce de moda. Fundo BRANCO PURO (#FFFFFF), liso e uniforme, ocupando todo o quadro - PROIBIDO cinza, off-white, bege, degrade, vinheta, textura, piso, parede ou mesa. Sem nenhum elemento adicional.",
        "A peca aparece VESTIDA por um modelo (adulto ou crianca, conforme o produto), em pe, de frente, centralizado, postura natural e relaxada, olhando pra camera.",
        "O modelo entra INTEIRO no quadro, de corpo todo, ocupando 70% a 85% da altura: cabeca, rosto, maos e pes dentro do enquadramento, com folga nas bordas.",
        "PROIBIDO cortar a cabeca, o rosto, o queixo, as maos ou os pes; PROIBIDO rosto borrado, apagado ou de costas.",
        "PROIBIDO mostrar a peca sozinha: sem cabide, sem manequim, sem flat lay, sem peca dobrada ou estendida na mesa.",
        "Iluminacao de estudio softbox frontal/lateral suave, sombra discreta no chao sob os pes, sem sombra dura. Foco nitido em toda a peca.",
        "SEM texto, sem selo, sem grafismo.",
      ].join(" "),
    };
  }
  if (img.key === "2-especificacoes") {
    return {
      ...img,
      label: "Infografico de callouts (roupa)",
      objective: [
        "Infografico de e-commerce de moda. Fundo cinza muito claro, liso.",
        "Faixa preta no topo, largura toda, com o nome do produto em maiusculas brancas e uma linha menor com o tipo da peca.",
        "Modelo em pe vestindo a peca, centralizada, ocupando ~55% da largura, sorrindo, olhando pra camera, luz de estudio suave.",
        "De 4 a 6 callouts ao redor: cada um uma seta preta fina e curva apontando EXATAMENTE para a parte citada da peca, com o rotulo em maiusculas pretas, negrito, fora da silhueta.",
        "Cada seta ancora numa parte REAL e visivel: gola, abotoamento, barra da manga, tecido do tronco, barra da peca de baixo.",
        "Rodape: faixa branca arredondada com os icones em contorno preto lado a lado, cada um com rotulo curto em maiusculas embaixo - UM icone por rotulo da faixa inferior da copy, nem mais nem menos (se a copy trouxer 3, sao 3). PROIBIDO completar a faixa com um rotulo que a copy nao listou.",
        REGRA_DADO_ROUPA,
      ].join(" "),
    };
  }
  if (img.key === "3-avaliacoes") {
    return {
      ...img,
      label: "Prova social (roupa)",
      objective: [
        "Prova social de moda: cards de avaliacao empilhados a esquerda e a modelo vestindo a peca a direita, em ambiente domestico claro e desfocado.",
        "De 3 a 4 cards brancos arredondados, cada um com estrelas, um titulo curto em negrito e uma frase de uma linha sobre caimento, conforto ou tecido.",
        "PROIBIDO selo de 'compra verificada', numero de clientes, porcentagem de satisfacao ou qualquer outro numero que afirme fato verificavel.",
        REGRA_DADO_ROUPA,
      ].join(" "),
    };
  }
  if (img.key === "4-ambientada") {
    return {
      ...img,
      label: "Grade de cenas de uso (roupa)",
      // Diferente da ambientada do padrao (foto pura), esta arte TEM grafismo:
      // pilula de rotulo por cena, legendas e rodape de icones. Sem isso o
      // prompt sai com header de "foto fotorrealista" e sem BRAND_STYLE.
      withGraphics: true,
      objective: [
        "Grade de cenas de uso da peca, em quadro unico.",
        "O NUMERO DE CENAS vem dos usos que a descricao do produto sustenta - nao e fixo. Com 2 usos, 2 cenas; com 3, 3; no maximo 5.",
        "NUNCA preencha o grid com um uso que a descricao nao sustenta: pijama nao vai pra academia, roupa de dormir nao vai pra trilha.",
        "Cada cena: a mesma peca vestida, num ambiente coerente com aquele uso, com um rotulo curto em pilula preta no canto superior e uma legenda de uma linha embaixo.",
        "Rodape: faixa branca arredondada com 4 icones em contorno e rotulos curtos.",
        REGRA_DADO_ROUPA,
      ].join(" "),
    };
  }
  return img;
});

const CONJUNTOS = { padrao: IMAGE_SET, roupa: IMAGE_SET_ROUPA, moveis: FURNITURE_IMAGE_SET };

// Artes de um conjunto. Conjunto desconhecido cai no padrao - nunca deixa o
// robo/worker sem prompt.
export function imageSetFor(setId) {
  return CONJUNTOS[setId] || IMAGE_SET;
}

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
function renderArtDirection(ad, img, { sceneOnly = false, cenaUnica = true } = {}) {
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
  // Omitido quando sceneOnly=true (openai cards 2/3): o texto sera adicionado por codigo,
  // nao pela IA — injetar copy aqui faria o modelo escrever texto na cena.
  if (!sceneOnly && img.key === "2-especificacoes" && ad.img2_specs) {
    const s = ad.img2_specs;
    lines.push("", "COPY DESTA IMAGEM (use ESTES textos em PT-BR; nao invente outros nem mude os numeros):");
    if (s.headline) lines.push(`- Headline (em duas cores da paleta): ${s.headline}`);
    if (s.subheadline) lines.push(`- Sub-headline: ${s.subheadline}`);
    const itens = Array.isArray(s.itens) ? s.itens.filter((i) => i && (i.titulo || i.descricao)) : [];
    if (itens.length) {
      lines.push("- Itens (icone de linha na cor de destaque + titulo bold + 1 linha de apoio):");
      for (const i of itens) lines.push(`  • ${[i.titulo, i.descricao].filter(Boolean).join(" — ")}`);
    }
    const rodapeS = filtrarRodape(s.beneficios_rodape);
    if (rodapeS.length) {
      lines.push(`- Faixa inferior de beneficios (use SO estes ${rodapeS.length}; nao complete a faixa com outros): ${rodapeS.join(" | ")}`);
    } else if (Array.isArray(s.beneficios_rodape) && s.beneficios_rodape.length) {
      lines.push("- SEM faixa inferior de beneficios nesta imagem (nao havia dado real pra ela). Nao invente rotulos para preencher.");
    }
  } else if (!sceneOnly && img.key === "3-avaliacoes" && ad.img3_avaliacoes) {
    const r = ad.img3_avaliacoes;
    lines.push("", "COPY DESTA IMAGEM (use ESTES textos; sempre 5 estrelas cheias, avatar so com iniciais - a disposicao dos cards vem do layout definido acima):");
    if (r.headline) lines.push(`- Headline (em duas cores da paleta): ${r.headline}`);
    if (r.subheadline) lines.push(`- Sub-headline: ${r.subheadline}`);
    const cards = Array.isArray(r.cards) ? r.cards.filter((c) => c && c.texto) : [];
    if (cards.length) {
      lines.push("- Cards de avaliacao:");
      for (const c of cards) lines.push(`  • ${c.iniciais ? `[${c.iniciais}] ` : ""}${c.texto}`);
    }
    const rodapeR = filtrarRodape(r.beneficios_rodape);
    if (rodapeR.length) {
      lines.push(`- Faixa inferior de beneficios (use SO estes ${rodapeR.length}; nao complete a faixa com outros): ${rodapeR.join(" | ")}`);
    } else if (Array.isArray(r.beneficios_rodape) && r.beneficios_rodape.length) {
      lines.push("- SEM faixa inferior de beneficios nesta imagem (nao havia dado real pra ela). Nao invente rotulos para preencher.");
    }
  } else if (img.key === "4-ambientada" && cenaUnica && ad.img4_ambiente) {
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
// `imageSet` e o conjunto do projeto (lib/image-sets.ts). Ausente/desconhecido =
// "padrao" = comportamento historico, byte a byte.
//
// No conjunto ROUPA varias regras gerais deste arquivo CONTRADIZEM as artes de
// vestuario dentro do mesmo prompt (grade x "nunca faca grade", modelo de frente
// x "sem rosto", peca vestida x POSE_APOIADA, angulo/layout/modelo JSON herdados
// do padrao pelo spread do IMAGE_SET_ROUPA). Contradicao dessas o gerador resolve
// pela regra generica - e a arte saia igual a de sempre, no worker PAGO. Por isso
// o conjunto precisa chegar ate aqui: nao da pra decidir isso so pelo slot.
export function buildPrompt(img, { title = "Produto", desc = "", imageCount = 1, styleReferenceCount = 0, artDirection = null, correction = "", target = "codex", sceneOnly = false, imageSet = "padrao", plainPrint = false, sensitiveLevel = 0 } = {}) {
  // Móveis é um conjunto fixo: não herda base genérica, preservação de marca,
  // diretor de arte ou regras de variação de câmera que quebrariam o hover.
  if (imageSet === "moveis") return buildFurniturePrompt(img, { title, desc, correction, imageCount, styleReferenceCount });
  const imageNum = String(img.key).charAt(0); // "1".."4"
  const isGraphics = Boolean(img.withGraphics);
  const hasBrief = artDirection && typeof artDirection === "object";

  const roupa = imageSet === "roupa";
  // No conjunto roupa a peca aparece VESTIDA por um modelo nas QUATRO artes,
  // inclusive na de fundo branco. Ate 2026-08-31 a 1 ficava de fora e herdava a
  // regra generica "sem rosto humano visivel, corte no peito/ombro": o gerador
  // vestia a peca numa pessoa e cortava a cabeca no queixo (caso real, SKU
  // 7861ST). Roupa em cabide/manequim/flat lay tambem nao serve - regra do dono.
  // So o nivel 3 tira a pessoa da imagem; ate o 2 ainda ha modelo (outra pessoa),
  // entao a proibicao generica de rosto so volta no ultimo degrau.
  const comModelo = roupa && sensitiveLevel < 3;
  const grade = roupa && img.key === "4-ambientada";

  const isTextCard = img.key === "2-especificacoes" || img.key === "3-avaliacoes";
  // "cena-só" (a IA gera so a cena, sem texto, e o compositor por codigo desenha
  // o texto). So vale quando o chamador PEDE (sceneOnly) — o padrao e a IA
  // desenhar o card inteiro com texto (modelo forte gpt-image-2.5-sunburst).
  const sceneOnlyMode = sceneOnly && isTextCard && target === "openai";
  // Composicao: o diretor de arte decide por produto (img2_specs.layout /
  // img3_avaliacoes.layout). So cai no defaultLayout fixo quando ele nao decidiu
  // (brief antigo em cache, ou falha na geracao do brief).
  const briefLayout = hasBrief
    ? String(
        (img.key === "2-especificacoes" && artDirection.img2_specs?.layout) ||
        (img.key === "3-avaliacoes" && artDirection.img3_avaliacoes?.layout) ||
        ""
      ).trim()
    : "";
  // defaultLayout e angleRule vem do conjunto padrao pelo spread do
  // IMAGE_SET_ROUPA: sao layout/angulo de produto parado e brigam com "modelo em
  // pe de frente" e "grade de cenas". No conjunto roupa quem manda e o objetivo.
  const layoutLine = briefLayout || (roupa ? "" : img.defaultLayout) || "";

  // Angulo: se o diretor marcou que NENHUMA referencia cobre o angulo deste slot,
  // troca a regra de girar a camera pela regra de variar so o enquadramento -
  // senao o modelo inventa a face que nunca viu (ver ANGLE_WITHOUT_REFERENCE).
  const semAnguloReal = hasBrief && (
    (Array.isArray(artDirection.imagens_sem_angulo_real)
      && artDirection.imagens_sem_angulo_real.map(Number).includes(Number(imageNum)))
    // Rede de seguranca: o diretor marcou de menos num caso real (1 foto so, as 4
    // imagens apontando pra ela, e ele listou so a imagem 4). Se este slot REUSA a
    // foto de um slot anterior, ele nao tem referencia propria do angulo dele - isso
    // e dedutivel, nao precisa do julgamento do modelo.
    || reusaReferenciaDeSlotAnterior(artDirection.referencia_por_imagem, imageNum)
  );
  const angleLine = roupa || !img.angleRule ? "" : (semAnguloReal ? ANGLE_WITHOUT_REFERENCE : img.angleRule);

  const objective = sceneOnlyMode
    ? SCENE_ONLY_OBJECTIVE
    // POSE_APOIADA fala de produto largado na superficie respeitando a gravidade
    // ("PROIBIDO produto em pe, escorado ou sobre suporte") - peca vestida por
    // modelo e exatamente isso, entao ela sai nas artes com modelo.
    : [layoutLine, angleLine, comModelo ? "" : POSE_APOIADA, img.objective].filter(Boolean).join("\n");

  // Mini-prompt de correcao (quando o revisor rejeitou a versao anterior deste
  // slot e escreveu o motivo). Prioridade maxima, mantendo fidelidade + identidade.
  const correctionBlock = String(correction || "").trim()
    ? [
        "CORRECAO PEDIDA PELO REVISOR (PRIORIDADE MAXIMA): a versao anterior desta imagem foi REJEITADA. Gere uma NOVA versao corrigindo exatamente o que o revisor apontou, mantendo a fidelidade ao produto e a mesma identidade visual do conjunto:",
        `\"${String(correction).trim()}\"`,
        "",
      ].join("\n")
    : "";

  // O modelo JSON do cliente (modelos-json.md) tambem prescreve composicao
  // ("posicao_texto", "composicao.cenario"...). Quando o diretor de arte decidiu o
  // layout, esse bloco vira a 3a instrucao contraditoria no mesmo prompt - e o
  // conteudo dele (headline, itens, cards) ja vem do brief. Entao sai.
  // No conjunto roupa nenhum modelo JSON entra: os modelos-json.md descrevem as
  // 4 artes do padrao (a #4 e uma foto ambientada UNICA), nao as de vestuario.
  const jsonModel = briefLayout || roupa ? null : JSON_MODELS[imageNum];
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
      ? (sceneOnlyMode
        ? "Voce e um fotografo de produto profissional para marketplace. Gere uma cena fotorrealista do produto (o texto sera adicionado por fora) seguindo a direcao de arte ja decidida (abaixo) - a mesma das outras imagens do conjunto. NAO inclua tipografia, icone, card de texto, headline, badge nem nenhum elemento grafico."
        : "Voce e um designer profissional de criativos para marketplace. A direcao de arte JA foi decidida (abaixo) e e a MESMA das outras 3 imagens do conjunto. NAO redecida cor, tema nem estilo: APLIQUE o brief fielmente nesta imagem, com layout de infografico nivel agencia. Preserve o logo/marca EXATAMENTE como aparece na foto de referencia; nao crie, nao redesenhe e nao invente logotipos, marcas nem embalagens.")
      : "Voce e um fotografo de produto profissional para marketplace. Gere UMA foto fotorrealista do produto, 100% fiel a(s) foto(s) de referencia, seguindo a direcao de arte ja decidida (abaixo) - a mesma das outras imagens do conjunto.";
    return [
      ...(correctionBlock ? [correctionBlock] : []),
      header,
      "",
      renderArtDirection(artDirection, img, { sceneOnly: sceneOnlyMode, cenaUnica: !grade }),
      "",
      `Objetivo desta imagem (${img.label}):`,
      objective,
      "",
      ...(isGraphics && !(sceneOnlyMode) ? [BRAND_STYLE, ""] : []),
      // modelBlock omitido na cena-only (openai 2/3): nao incluir instrucoes de texto
      ...(!(sceneOnlyMode) ? modelBlock : []),
      FIDELITY,
      "",
      // Excecao de estampa licenciada: COLADA no FIDELITY, que manda o oposto.
      ...(plainPrint ? [PLAIN_PRINT, ""] : []),
      // Contorno de conteudo sensivel, na ordem em que a escada sobe. Tambem
      // COLADO aqui: os dois sobrepoem instrucoes que vieram antes (ambiente e
      // pose do brief no nivel 1; "peca vestida por um modelo" no nivel 2).
      ...(sensitiveLevel >= 1 ? [SCENE_NEUTRAL, ""] : []),
      ...(sensitiveLevel >= 2 ? [OTHER_MODEL, ""] : []),
      ...(sensitiveLevel >= 3 ? [NO_MODEL, ""] : []),
      commonRules(target, { sceneOnly: sceneOnlyMode, grade, comModelo }),
      "",
      FORBIDDEN_COPY,
      "",
      `Titulo do produto: ${title}`,
      "Descricao / informacoes (unica fonte de dados reais):",
      desc || "Nao informada",
      "",
      `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto (cor, formato, rotulo, logotipo, marca, embalagem, quantidade) - copie o logotipo/marca/embalagem fielmente, nunca invente.`,
    ].join("\n");
  }

  // ----- Modo antigo (sem diretor): cada imagem decide pela base de conhecimento -----
  // So as imagens COM grafismo (2 e 3) precisam da base completa; as fotos puras
  // (1 e 4) economizam ~25k chars. A #4 recebe so a ambientacao compacta.
  // Para openai + cards 2/3 (scene-only), pulamos a base de conhecimento.
  let header;
  if (sceneOnlyMode) {
    // Para openai + cards 2/3: cena simples sem base de conhecimento
    header = [
      "Voce e um designer de criativos para marketplace. Gere uma CENA para card de marketplace (o texto sera adicionado por fora). Siga o objetivo abaixo fielmente.",
      "",
    ];
  } else if (isGraphics) {
    // Para codex ou outros targets: modo completo com base de conhecimento
    header = [
      "Voce e um Agente Profissional de Criativos para Marketplace, especialista em imagens de alta conversao para Mercado Livre/Shopee/Amazon.",
      "Use a BASE DE CONHECIMENTO abaixo (a mesma do agente original) para ANALISAR este produto pela foto + descricao e DECIDIR a direcao de arte ESPECIFICA dele: tipo de compra, categoria, DNA visual, cor de destaque da marca, TEMA/mundo do produto, beneficios, objecoes, personas, cena/composicao e copy. A base e CONDICIONAL: aplique so o que combina com ESTE produto (um eletronico/ferramenta/cosmetico NAO leva estilo de brinquedo). Preserve o logo/marca EXATAMENTE como aparece na foto de referencia; nao crie, nao redesenhe e nao invente logotipos, marcas nem embalagens. Depois gere ESTA imagem aplicando a sua analise.",
      "",
      "===== BASE DE CONHECIMENTO (use para decidir, nao copie literalmente) =====",
      KNOWLEDGE,
      ...(COPY_KNOWLEDGE ? ["\n=====\n", COPY_KNOWLEDGE] : []),
      "===== FIM DA BASE DE CONHECIMENTO =====",
      "",
    ];
  } else {
    // Para fotos puras (1 e 4)
    header = [
      "Voce e um fotografo de produto profissional para marketplace. Gere UMA foto fotorrealista do produto, 100% fiel a(s) foto(s) de referencia.",
      "Analise pela foto o tipo de produto e escolha luz, cena e composicao coerentes com a categoria dele. Siga o objetivo abaixo.",
      "",
    ];
  }
  return [
    ...(correctionBlock ? [correctionBlock] : []),
    ...header,
    `Objetivo desta imagem (${img.label}):`,
    objective,
    "",
    ...(isGraphics && !(sceneOnlyMode) ? [BRAND_STYLE, ""] : []),
    // Ambientacao por categoria descreve UMA cena unica - nao serve pra grade.
    ...(img.key === "4-ambientada" && !grade ? [CATEGORY_AMBIANCE, ""] : []),
    // modelBlock omitido na cena-only (openai 2/3): nao incluir instrucoes de texto
    ...(!(sceneOnlyMode) ? modelBlock : []),
    FIDELITY,
    "",
    // Excecao de estampa licenciada: COLADA no FIDELITY, que manda o oposto.
    ...(plainPrint ? [PLAIN_PRINT, ""] : []),
    // Contorno de conteudo sensivel, na ordem em que a escada sobe. Tambem
    // COLADO aqui: os dois sobrepoem instrucoes que vieram antes (ambiente e
    // pose do brief no nivel 1; "peca vestida por um modelo" no nivel 2).
    ...(sensitiveLevel >= 1 ? [SCENE_NEUTRAL, ""] : []),
    ...(sensitiveLevel >= 2 ? [OTHER_MODEL, ""] : []),
    ...(sensitiveLevel >= 3 ? [NO_MODEL, ""] : []),
    commonRules(target, { sceneOnly: sceneOnlyMode, grade, comModelo }),
    "",
    FORBIDDEN_COPY,
    "",
    `Titulo do produto: ${title}`,
    "Descricao / informacoes (unica fonte de dados reais):",
    desc || "Nao informada",
    "",
    `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto (cor, formato, rotulo, logotipo, marca, embalagem) - copie o logotipo/marca/embalagem fielmente, nunca invente.`,
  ].join("\n");
}

// Monta o prompt de uma imagem EXTRA gerada a partir de uma referencia visual
// (slots 5/6, "imagem por referencia"). Diferente de buildPrompt: nao usa
// IMAGE_SET (catalogo fixo dos 4 slots) - a composicao vem do styleBrief,
// extraido dinamicamente da foto de referencia (lib/image-reference-style.ts,
// servido ao robo por /api/images/style-brief).
//
// A foto de referencia NAO e anexada aqui de proposito: o gerador recebe so a
// descricao textual da composicao dela. Como a extracao proibe citar marca/logo/
// texto, a marca da referencia nao chega ao gerador - nao ha o que copiar. Anexar
// a foto sairia de graca e mostraria a composicao real, mas devolveria esse risco;
// o dono decidiu pagar o texto e manter a garantia (2026-08-26).
//
// Deliberadamente NAO inclui BRAND_STYLE (o molde fixo dos cards 2/3): o
// objetivo desta imagem e justamente destoar do padrao de sempre, seguindo o
// estilo da referencia em vez do BRAND_STYLE padrao.
export function buildReferenceStylePrompt({
  styleBrief = "",
  title = "Produto",
  desc = "",
  artDirection = null,
  correction = "",
  imageCount = 1,
  target = "codex",
} = {}) {
  const hasBrief = artDirection && typeof artDirection === "object";

  const correctionBlock = String(correction || "").trim()
    ? [
        "CORRECAO PEDIDA PELO REVISOR (PRIORIDADE MAXIMA): a versao anterior desta imagem foi REJEITADA. Gere uma NOVA versao corrigindo exatamente o que o revisor apontou, mantendo a fidelidade ao produto:",
        `"${String(correction).trim()}"`,
        "",
      ].join("\n")
    : "";

  const styleBlock = [
    "ESTILO E COMPOSICAO A SEGUIR (extraido de uma imagem de referencia de OUTRO produto; aplique SOMENTE o layout/composicao descritos abaixo - NUNCA a marca, o logotipo, o texto ou o produto da referencia):",
    String(styleBrief || "").trim() || "(sem estilo especifico - use um infografico de marketplace limpo e profissional)",
    "Se a composicao descrita nao couber neste produto, siga o espirito dela num infografico de marketplace limpo e profissional - nunca force o produto num molde que nao serve.",
  ].join("\n");

  const artDirectionLines = hasBrief
    ? [
        (artDirection.cor_destaque || artDirection.cor_secundaria || artDirection.neutro) &&
          `- Paleta -> destaque: ${fmtColor(artDirection.cor_destaque) || "n/d"}; secundaria: ${fmtColor(artDirection.cor_secundaria) || "n/d"}; neutro: ${fmtColor(artDirection.neutro) || "n/d"}. Use EXATAMENTE estas cores, NAO as da imagem de referencia de estilo.`,
        artDirection.tema_mundo && `- Tema/mundo: ${artDirection.tema_mundo}`,
        artDirection.tipografia && `- Tipografia: ${artDirection.tipografia}`,
      ].filter(Boolean)
    : [];
  const artDirectionBlock = artDirectionLines.length
    ? ["IDENTIDADE VISUAL DESTE PRODUTO (paleta/tema ja definidos para o conjunto de imagens dele):", ...artDirectionLines].join("\n")
    : "";

  return [
    ...(correctionBlock ? [correctionBlock] : []),
    "Voce e um designer profissional de criativos para marketplace. Gere UMA imagem nova do PRODUTO da(s) foto(s) de referencia anexada(s), aplicando o ESTILO E COMPOSICAO abaixo (descrito a partir de uma referencia visual de outro produto) com a IDENTIDADE VISUAL (cores/tema) ja definida para ESTE produto.",
    "",
    styleBlock,
    "",
    ...(artDirectionBlock ? [artDirectionBlock, ""] : []),
    "Objetivo desta imagem: infografico de marketplace nivel agencia, com o PRODUTO real (fiel as fotos anexadas) protagonista, seguindo o estilo de composicao descrito acima.",
    "",
    FIDELITY,
    "",
    commonRules(target),
    "",
    FORBIDDEN_COPY,
    "",
    `Titulo do produto: ${title}`,
    "Descricao / informacoes (unica fonte de dados reais):",
    desc || "Nao informada",
    "",
    `Fotos de referencia do PRODUTO anexadas: ${imageCount}. TODAS as fotos anexadas sao do MESMO produto, o desta imagem - use-as como referencia visual ABSOLUTA (cor, formato, rotulo, logotipo, marca, embalagem, quantidade) e copie o logotipo/marca/embalagem fielmente, nunca invente. O estilo/composicao veio de OUTRO produto e chegou aqui so como texto - nao ha foto dele anexada.`,
  ].join("\n");
}

// Prompt de uma IDEIA DE FOTO aceita pelo operador (slots 5/6, ver lib/foto-ideas.ts).
// Irmao de buildReferenceStylePrompt: a diferenca e o OBJETIVO. Aquele monta um
// infografico a partir da composicao de outro anuncio; este monta uma FOTO do
// produto real - outro angulo, macro no material, kit separado - que e o que as
// ideias sao na pratica. Mesmo bloco de fidelidade, mesmas regras comuns.
export function buildIdeaPhotoPrompt({
  ideia = "",
  title = "Produto",
  desc = "",
  artDirection = null,
  correction = "",
  imageCount = 1,
  target = "codex",
  fotoBaseNaPrimeira = false,
} = {}) {
  const correctionBlock = String(correction || "").trim()
    ? [
        "CORRECAO PEDIDA PELO REVISOR (PRIORIDADE MAXIMA): a versao anterior desta imagem foi REJEITADA. Gere uma NOVA versao corrigindo exatamente o que o revisor apontou, mantendo a fidelidade ao produto:",
        `"${String(correction).trim()}"`,
        "",
      ].join("\n")
    : "";

  // O robo poe a foto que SUSTENTA a ideia em primeiro lugar (fotoBaseUrl, ver
  // codex-image-robot.mjs). Dizer isso ao gerador e o que amarra o pedido a UMA
  // foto concreta - sem isso ele escolhe sozinho de onde tirar o detalhe.
  const fotoBaseLinha = fotoBaseNaPrimeira
    ? "- A PRIMEIRA foto anexada e a que sustenta este pedido: o detalhe ou angulo pedido APARECE NELA. Tire o enquadramento dela. As outras fotos servem so pra fidelidade do produto (cor, material, marca), nunca pra decidir o que aproximar."
    : "";

  const ambienteLinha = artDirection && typeof artDirection === "object" && artDirection.tema_mundo
    ? `Se a foto pedir superficie/fundo alem do branco, mantenha coerencia com o mundo ja definido pro produto: ${artDirection.tema_mundo}.`
    : "Fundo neutro e limpo (branco ou superficie discreta), sem cenario que dispute atencao com o produto.";

  return [
    ...(correctionBlock ? [correctionBlock] : []),
    "Voce e um fotografo de produto para e-commerce. Gere UMA foto nova do PRODUTO das fotos de referencia anexadas, seguindo EXATAMENTE o pedido abaixo.",
    "",
    "PEDIDO DESTA FOTO:",
    String(ideia || "").trim() || "Foto limpa do produto em fundo branco, angulo diferente das demais.",
    "",
    "COMO EXECUTAR:",
    "- E uma FOTO, nao um infografico: PROIBIDO texto, headline, rotulo sobreposto, icone, seta, callout, moldura, selo ou qualquer grafismo. Se o pedido citar um texto, ignore o texto e fotografe so o produto.",
    "- O pedido descreve ENQUADRAMENTO (distancia, angulo, recorte, quantas unidades aparecem), nunca uma mudanca no produto.",
    ...(fotoBaseLinha ? [fotoBaseLinha] : []),
    `- ${ambienteLinha}`,
    "- Luz de estudio suave, foco nitido na parte que o pedido manda mostrar, sem sombra dura.",
    "- O QUE O PEDIDO MANDA MOSTRAR JA APARECE numa das fotos anexadas - o pedido nasceu de la. Fotografe o que esta la, de mais perto ou de outro ponto de vista: e PROIBIDO completar, deduzir ou inventar textura, acabamento, peca, face, encaixe ou gravacao que voce nao consegue ver nas fotos anexadas. Se o pedido parecer exigir algo que nao aparece em nenhuma delas, fique no que aparece.",
    "- MACRO/ZOOM: aproximar NAO autoriza desenhar detalhe novo. Amplie o que existe na foto, mantendo o mesmo material, a mesma cor, o mesmo brilho e as mesmas marcas/emendas - sem acrescentar textura, relevo, costura ou gravacao que nao esteja la.",
    "- QUANTIDADE: se o pedido for o kit/jogo com as unidades separadas, use EXATAMENTE a quantidade que aparece nas fotos anexadas ou que a descricao declara. Nunca invente uma unidade a mais nem esconda uma a menos.",
    "",
    FIDELITY,
    "",
    POSE_APOIADA,
    "",
    commonRules(target, { sceneOnly: true }),
    "",
    FORBIDDEN_COPY,
    "",
    `Titulo do produto: ${title}`,
    "Descricao / informacoes:",
    desc || "Nao informada",
    "",
    `Fotos de referencia do PRODUTO anexadas: ${imageCount}. TODAS sao do MESMO produto, o desta foto - referencia visual ABSOLUTA de cor, formato, material, rotulo, logotipo, marca, embalagem e quantidade.`,
  ].join("\n");
}
