import { readKnowledge } from "@/lib/image-art-direction";

// ===========================================================================
// SUGESTAO DE FOTOS POR NICHO.
//
// Espelha lib/image-art-direction.ts (mesma chamada multimodal, mesma base de
// conhecimento de nicho): le a descricao + as fotos reais do produto e devolve
// uma LISTA DE IDEIAS de foto que aquele nicho costuma ter. Nao gera nada - quem
// decide e o operador, que aceita ate 2 ideias (os slots 5/6).
//
// Por que existe: as 4 fotos obrigatorias cobrem o basico, e o que falta no
// anuncio e a foto especifica do nicho (zoom no material, o kit separado peca por
// peca, o produto de outro angulo). O diretor de arte ja conhece o nicho, mas so
// decide ESTILO - nunca "que foto falta aqui".
//
// Ver docs/superpowers/specs/2026-09-22-sugestao-de-fotos-por-nicho-design.md
// ===========================================================================

export type FotoIdeia = {
  // Titulo curto da ideia ("Zoom no acabamento do cabo").
  titulo: string;
  oQueMostra: string;
  porQue: string;
  // "foto" = reenquadramento fotografico do produto real (a maioria: outro
  // angulo, kit separado, macro do material). "arte" = infografico/composicao.
  // Decide qual prompt o robo monta (scripts/image-prompt.mjs).
  tipo: "foto" | "arte";
  // Numero (1-based) da foto anexada que SUSTENTA a ideia. Obrigatorio - ver
  // parseFotoIdeas.
  fotoBase: number;
  // O que a foto_base MOSTRA, literal, que sustenta a ideia. Obrigatorio: e a
  // prova de que a ideia saiu da foto e nao do repertorio do nicho. Vai pro robo
  // junto do pedido e aparece na tela pro operador conferir.
  evidencia: string;
  // O que o modelo VE: essa foto ja existe no conjunto atual?
  jaExiste: boolean;
};

// Teto de ideias pedidas. Nao e teto de aceite: o aceite e 2 (os slots 5/6).
export const MAX_IDEIAS = 10;
const ABORDAGENS_VISUAIS = new Set([
  "ambientada",
  "diferencial",
  "detalhe",
  "angulo",
  "escala",
  "funcionamento",
  "composicao",
  "outra",
]);
const ENQUADRAMENTO_DE_CLOSE = /\b(macro|macrofotografia|close(?:[ -]?up)?|zoom|detalhe(?: ampliado)?|aproximacao|recorte|vista de perto|textura ampliada)\b/;

export function buildFotoIdeasPrompt({
  title,
  desc,
  photoCount = 1,
}: {
  title: string;
  desc: string;
  photoCount?: number;
}): string {
  const knowledge = readKnowledge();
  return `Voce e um DIRETOR DE FOTOGRAFIA de e-commerce especialista em marketplace (Mercado Livre/Shopee/Amazon).
Sua tarefa: olhar as ${photoCount} FOTO(S) reais do produto anexadas e a descricao, e listar ATE ${MAX_IDEIAS} IDEIAS DE FOTO que um anuncio DESTE NICHO costuma ter.

ESTE PRODUTO JA TEM AS 4 IMAGENS ABAIXO - NENHUMA DELAS PODE VIRAR SUGESTAO:
1. FUNDO BRANCO: o produto inteiro, com TODAS as unidades do kit/jogo, em fundo branco puro. Ja mostra a quantidade, o conjunto completo, a cor e a forma geral.
2. ESPECIFICACOES: infografico com as specs e beneficios (capacidade, medida, material, acabamento, quantidade de pecas, modelo, cor) em texto sobre a arte.
3. PROVA SOCIAL: infografico com cards de avaliacao/depoimento de clientes.
4. AMBIENTADA: o produto SENDO USADO numa cena real de uso (mesa posta, bancada, ambiente da casa), com pessoa ou objeto de escala.

Voce esta sugerindo a 5a e a 6a foto, NAO repetindo literalmente uma das 4. E PROIBIDO sugerir:
- "o jogo/kit completo", "as N unidades lado a lado", "produto inteiro em fundo branco" -> isso E a imagem 1.
- uma ficha generica que repete todas as especificacoes e beneficios -> isso E a imagem 2.
- qualquer coisa com avaliacao, depoimento, estrelas, "quem comprou recomenda" -> isso E a imagem 3.
- uma cena generica do produto sendo usado, sem contexto ou informacao nova -> isso E a imagem 4.
Uma ideia pode explorar especificacao ou ambiente SE trouxer um recorte diferente e complementar - por exemplo, uma arte que destaque UMA especificacao verdadeira que ajude a decidir, ou uma cena que mostre escala/contexto de uso de um jeito que a ambientada generica nao mostra. Nao descarte essas abordagens por categoria; descarte apenas repeticoes sem valor novo.

REGRA DE VARIEDADE (obrigatoria):
- A lista NAO pode ser uma sequencia de macros e closes. No maximo UMA ideia pode ter como foco principal um macro/close de detalhe.
- Varie o papel visual das ideias: priorize pelo menos uma cena ambientada/contextualizada e uma ideia de especificacao ou diferencial visual quando as fotos e os dados do produto derem base para elas. Preencha o restante com abordagens diferentes, como escala, funcionamento, composicao do kit, detalhe ou angulo.
- As duas primeiras ideias, que sao as mais importantes para o operador, devem ter abordagens visuais diferentes. Nao coloque duas ideias de close, nem duas cenas quase iguais, entre as primeiras.
- Gere menos ideias se nao houver variedade sustentada pelas evidencias; nunca complete a lista repetindo a mesma abordagem.

O QUE PROCURAR: uma foto ou arte complementar que responda a uma duvida ainda aberta. Pode ser uma cena ambientada com contexto, uma especificacao/diferencial em destaque, comparacao de escala, funcionamento, composicao do kit, outro angulo ou um detalhe de material/acabamento - desde que a abordagem seja diferente das demais sugestoes e das 4 imagens basicas.

O QUE E UMA BOA IDEIA AQUI:
- Nao precisa ser uma arte complexa: pode ser uma foto de uso/contexto, uma arte que destaque um diferencial comprovado ou um reenquadramento do produto. O importante e variar a abordagem visual e responder uma duvida diferente em cada ideia.
- Exemplo real (jogo de 6 colheres com cabo texturizado, que ja tem as 4 imagens): BOM -> "uma colher isolada na mesa posta, mostrando a escala junto ao prato", "arte destacando o cabo texturizado" (so se a textura estiver comprovada na foto e/ou descricao), "uma colher de perfil, com a curvatura visivel" (so se a foto anexada sustentar esse angulo), "macro do relevo no cabo". RUIM -> "as 6 pecas lado a lado" (e a imagem 1), repetir a ficha inteira (e a imagem 2), repetir a mesma cena generica da imagem 4, ou sugerir quatro closes quase iguais.
- Ideia BOA responde a uma duvida de compra que as 4 imagens deixam em aberto: como e esse material de perto? como fica o produto num contexto de uso especifico? qual diferencial comprovado ajuda a escolher? como e por tras/por baixo? A lista deve cobrir perguntas diferentes, nao reformular a mesma.
- Nao tente cobrir o produto inteiro de novo. Cada sugestao deve trazer um angulo de venda ou contexto visual proprio, nao so aproximar a camera.

REGRA MAIS IMPORTANTE - SO O QUE VOCE VE:
- Toda ideia tem que se apoiar numa foto ANEXADA. Preencha "foto_base" com o NUMERO (1-based) da foto que sustenta a ideia.
- Preencha "evidencia" com o que essa foto MOSTRA, literalmente, que sustenta a ideia - onde esta no quadro e como aparece (ex.: "a borda de um prato com o filete dourado aparece nitida no canto direito"). Se voce nao consegue apontar isso na foto, a ideia nao existe: descarte.
- Especificacao, medida e diferencial escritos em arte so podem usar fatos explicitos no titulo/descricao/dados recebidos; nao invente valores ou beneficios. A foto_base continua obrigatoria para comprovar o aspecto visual do produto que a arte vai destacar.
- IDEIA DE ANGULO (de lado, perfil, por baixo, verso, de cima, empilhado) so vale se a foto_base JA MOSTRA o produto daquele angulo. Foto frontal nao sustenta "visto de lado"; foto de cima nao sustenta "a base por baixo". Macro/close so do que aparece NITIDO na foto_base.
- E PROIBIDO propor foto de uma face, parte, detalhe, acessorio ou embalagem que NAO APARECE em nenhuma foto anexada. Se todas as fotos sao frontais, NAO proponha "foto do verso" - nao existe verso fotografado, e o gerador acabaria INVENTANDO essa face.
- Nao complete o kit pelo que a categoria costuma trazer nem pelo que a descricao lista. A descricao serve pro texto; a FOTO manda no que existe.
- Na duvida sobre se algo aparece numa foto, NAO proponha a ideia.

PARA CADA IDEIA, responda tambem:
- "ja_existe": true se uma das FOTOS ANEXADAS ja mostra exatamente esse enquadramento, false se nao. E so sobre as fotos anexadas - as 4 imagens do produto voce ja tratou acima, descartando o que repetia. Julgue foto a foto, sem deduzir.
- "tipo": "foto" quando for reenquadramento/close/recorte do produto real (o caso comum), "arte" so quando a ideia for mesmo um infografico com texto e grafismo.

ORDEM: a lista vem ORDENADA POR IMPACTO DE VENDA - a ideia que mais remove duvida de compra vem primeiro. O operador so vai aceitar as 2 primeiras que servirem, entao nao "guarde o melhor pro fim".

Devolva MENOS ideias em vez de completar a lista com ideia fraca ou com foto que voce nao viu. Produto simples pode render 3 ideias, e esta certo.

Responda SOMENTE com JSON valido, sem markdown, exatamente neste formato:
{
  "ideias": [
    {
      "titulo": "titulo curto da foto (max 6 palavras)",
      "o_que_mostra": "1 frase: o enquadramento concreto (distancia, angulo, o que ocupa o quadro)",
      "por_que": "1 frase: a duvida de compra que essa foto resolve",
      "tipo": "foto | arte",
      "abordagem": "ambientada | diferencial | detalhe | angulo | escala | funcionamento | composicao | outra",
      "foto_base": 1,
      "evidencia": "o que a foto 1 mostra, literal, que sustenta esta ideia",
      "ja_existe": false
    }
  ]
}

===== BASE DE CONHECIMENTO DO NICHO (use para decidir, nao copie literalmente) =====
${knowledge || "(base de conhecimento indisponivel - decida pela foto e descricao)"}
===== FIM DA BASE =====

Titulo do produto: ${title}

Descricao / informacoes:
${desc || "Nao informada"}`;
}

// Parse TOLERANTE + trava mecanica. Mesma licao de clampTitleSeo/stripDadoDeFicha:
// a regra "so o que aparece na foto" esta no prompt, mas prompt e instrucao, nao
// garantia. Ideia sem foto_base valida (fora de 1..photoCount) ou sem evidencia
// (o que a foto mostra que a sustenta) e DESCARTADA aqui -
// e justamente a ideia que faria o gerador desenhar uma face que ninguem fotografou.
export function parseFotoIdeas(content: string, photoCount: number): FotoIdeia[] {
  const cleaned = String(content || "")
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("Resposta das sugestoes de foto nao contem JSON valido");
    parsed = JSON.parse(match[0]);
  }

  const lista = (parsed as { ideias?: unknown })?.ideias;
  if (!Array.isArray(lista)) return [];

  // O modelo pode repetir uma ideia com titulos diferentes. Mantemos a primeira
  // abordagem de cada tipo e permitimos no maximo um close mesmo se ele marcar os
  // demais com categorias diferentes. Respostas antigas sem o campo continuam
  // no formato legado, sem as novas travas de variedade.
  const respostaComAbordagens = lista.some((item) => {
    const raw = item as Record<string, unknown>;
    return Boolean(String(raw?.abordagem ?? "").trim());
  });
  const abordagensVistas = new Set<string>();
  let jaTemClose = false;
  return lista
    .map((item): FotoIdeia | null => {
      const raw = item as Record<string, unknown>;
      const titulo = String(raw?.titulo ?? "").trim();
      const oQueMostra = String(raw?.o_que_mostra ?? "").trim();
      const fotoBase = Number(raw?.foto_base);
      const evidencia = String(raw?.evidencia ?? "").trim();
      const abordagem = String(raw?.abordagem ?? "")
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      if (!titulo) return null;
      if (!Number.isInteger(fotoBase) || fotoBase < 1 || fotoBase > photoCount) return null;
      if (!evidencia) return null;
      if (abordagem && !ABORDAGENS_VISUAIS.has(abordagem)) return null;
      if (abordagem && abordagensVistas.has(abordagem)) return null;
      const enquadramento = `${titulo} ${oQueMostra}`
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      const eClose =
        respostaComAbordagens && (abordagem === "detalhe" || ENQUADRAMENTO_DE_CLOSE.test(enquadramento));
      if (eClose && jaTemClose) return null;
      if (abordagem) abordagensVistas.add(abordagem);
      if (eClose) jaTemClose = true;
      return {
        titulo,
        oQueMostra,
        porQue: String(raw?.por_que ?? "").trim(),
        tipo: String(raw?.tipo ?? "").toLowerCase() === "arte" ? "arte" : "foto",
        fotoBase,
        evidencia,
        jaExiste: raw?.ja_existe === true,
      };
    })
    .filter((ideia): ideia is FotoIdeia => ideia !== null)
    .slice(0, MAX_IDEIAS);
}

// O TEXTO que vai pro robo quando a ideia e aceita. Entra no lugar do styleBrief
// da foto de referencia (app/api/images/style-brief) - o gerador continua recebendo
// so uma string, como sempre recebeu.
// A evidencia vai junto: diz ao gerador QUAL parte da foto anexada o pedido
// aproxima, em vez de deixa-lo escolher (e inventar) o detalhe.
export function ideaBriefText(ideia: Pick<FotoIdeia, "titulo" | "oQueMostra"> & { evidencia?: string }): string {
  const pedido = [ideia.titulo, ideia.oQueMostra].map((s) => String(s || "").trim()).filter(Boolean).join(": ");
  const evidencia = String(ideia.evidencia || "").trim();
  return evidencia ? `${pedido}. Na foto de referencia: ${evidencia}` : pedido;
}

// A lista EXATA de fotos que o modelo ve, na ordem em que ve. Unico ponto: a
// sugestao numera as fotos por ela (foto_base) e o aceite traduz esse numero de
// volta pra URL por ela. Se cada lado cortasse a lista do seu jeito, a foto 3 da
// sugestao viraria outra foto no aceite.
export function fotosParaSugestao(photoUrls: string[]): string[] {
  // Mesmo corte de 8 fotos do diretor de arte, pelo mesmo motivo: a foto do
  // angulo util pode estar na posicao 7 do anuncio.
  return photoUrls.filter((u) => typeof u === "string" && /^https?:\/\//i.test(u)).slice(0, 8);
}

// Chama o modelo (mesmo padrao multimodal de generateArtDirection) e devolve as
// ideias ja filtradas. Lanca em erro de API/timeout - a rota traduz pro operador.
export async function generateFotoIdeas({
  title,
  desc,
  photoUrls,
}: {
  title: string;
  desc: string;
  photoUrls: string[];
}): Promise<FotoIdeia[]> {
  const apiKey = process.env.AI_API_KEY;
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  // Modelo PROPRIO desta tarefa, separado do AI_MODEL (titulo/descricao/diretor de
  // arte). Roda so quando o operador clica, entao pagar um modelo melhor aqui custa
  // pouco no total. GLM 5.3 Flash: Intelligence Index 42 contra 18 do Gemini 3
  // Flash, a 1/6 do preco de saida (comparativo de 2026-09-23).
  const model = process.env.AI_MODEL_FOTO_IDEAS || "z-ai/glm-5.3-flash";
  if (!apiKey) throw new Error("AI_API_KEY nao configurado");

  const photos = fotosParaSugestao(photoUrls);
  if (!photos.length) throw new Error("Produto sem foto para analisar");

  const prompt = buildFotoIdeasPrompt({ title, desc, photoCount: photos.length });
  const userContent: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  for (const url of photos) userContent.push({ type: "image_url", image_url: { url } });

  const controller = new AbortController();
  // 90s (era 45): o GLM e ~3,5x mais lento que o Gemini e ainda raciocina antes
  // de responder. Operador clicou e espera - melhor esperar que falhar.
  const timeout = setTimeout(() => controller.abort(), 90_000);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "Central Visual de Curadoria - Sugestao de Fotos",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Voce e um diretor de fotografia de e-commerce. Responda somente JSON valido, sem markdown, seguindo exatamente o formato pedido." },
          { role: "user", content: userContent },
        ],
        temperature: 0.4,
        // Modelo de RACIOCINIO: o raciocinio sai do MESMO orcamento de max_tokens.
        // Com 2000, o GLM gastava tudo pensando e devolvia resposta vazia - medido
        // no comparativo de titulos, onde ele falhou 10/10 com max_tokens 900. O
        // orcamento cobre raciocinio + resposta; "medium" porque julgar angulo e
        // exatamente o que esta tarefa precisa. Modelo sem raciocinio ignora o campo.
        max_tokens: 8000,
        reasoning: { effort: "medium" },
        // Modelo aberto: varios provedores rodam o GLM no OpenRouter, com vazao bem
        // diferente. No comparativo de 2026-09-23, pedir o de maior vazao derrubou o
        // pior caso de 38s pra 14s na copy. Modelo com provedor unico ignora.
        provider: { sort: "throughput" },
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Tempo limite das sugestoes de foto excedido apos 90 segundos");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const raw = await response.json();
  if (!response.ok) throw new Error(`Erro IA ${response.status}: ${JSON.stringify(raw)}`);

  return parseFotoIdeas(raw.choices?.[0]?.message?.content ?? "", photos.length);
}
