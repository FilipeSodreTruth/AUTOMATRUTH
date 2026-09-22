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
  // O que o modelo VE: essa foto ja existe no conjunto atual?
  jaExiste: boolean;
};

// Teto de ideias pedidas. Nao e teto de aceite: o aceite e 2 (os slots 5/6).
export const MAX_IDEIAS = 10;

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

O QUE E UMA BOA IDEIA AQUI:
- Na maioria das vezes NAO e uma arte complexa. E um reenquadramento do produto real: o mesmo produto de outro angulo, um macro no acabamento/material, a peca isolada, o kit aberto com as unidades separadas, a parte que encaixa vista de perto.
- Exemplo real (jogo de colheres com cabo texturizado): "macro no cabo mostrando a textura", "uma colher isolada no fundo branco", "as 6 pecas do jogo lado a lado". Tres ideias, nenhuma delas um infografico.
- Ideia BOA responde a uma duvida de compra que as fotos atuais deixam em aberto (que material e? vem quantas pecas? como e o encaixe? qual o tamanho real?).

REGRA MAIS IMPORTANTE - SO O QUE VOCE VE:
- Toda ideia tem que se apoiar numa foto ANEXADA. Preencha "foto_base" com o NUMERO (1-based) da foto que sustenta a ideia.
- E PROIBIDO propor foto de uma face, parte, detalhe, acessorio ou embalagem que NAO APARECE em nenhuma foto anexada. Se todas as fotos sao frontais, NAO proponha "foto do verso" - nao existe verso fotografado, e o gerador acabaria INVENTANDO essa face.
- Nao complete o kit pelo que a categoria costuma trazer nem pelo que a descricao lista. A descricao serve pro texto; a FOTO manda no que existe.
- Na duvida sobre se algo aparece numa foto, NAO proponha a ideia.

PARA CADA IDEIA, responda tambem:
- "ja_existe": true se uma das fotos anexadas JA mostra exatamente isso, false se nao. Julgue foto a foto, sem deduzir - e so uma observacao, nao um julgamento sobre o conjunto.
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
      "foto_base": 1,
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
// garantia. Ideia sem foto_base valida (fora de 1..photoCount) e DESCARTADA aqui -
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

  return lista
    .map((item): FotoIdeia | null => {
      const raw = item as Record<string, unknown>;
      const titulo = String(raw?.titulo ?? "").trim();
      const fotoBase = Number(raw?.foto_base);
      if (!titulo) return null;
      if (!Number.isInteger(fotoBase) || fotoBase < 1 || fotoBase > photoCount) return null;
      return {
        titulo,
        oQueMostra: String(raw?.o_que_mostra ?? "").trim(),
        porQue: String(raw?.por_que ?? "").trim(),
        tipo: String(raw?.tipo ?? "").toLowerCase() === "arte" ? "arte" : "foto",
        fotoBase,
        jaExiste: raw?.ja_existe === true,
      };
    })
    .filter((ideia): ideia is FotoIdeia => ideia !== null)
    .slice(0, MAX_IDEIAS);
}

// O TEXTO que vai pro robo quando a ideia e aceita. Entra no lugar do styleBrief
// da foto de referencia (app/api/images/style-brief) - o gerador continua recebendo
// so uma string, como sempre recebeu.
export function ideaBriefText(ideia: Pick<FotoIdeia, "titulo" | "oQueMostra">): string {
  return [ideia.titulo, ideia.oQueMostra].map((s) => String(s || "").trim()).filter(Boolean).join(": ");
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
  const model = process.env.AI_MODEL || "google/gemini-3-flash-preview";
  if (!apiKey) throw new Error("AI_API_KEY nao configurado");

  // Mesmo corte de 8 fotos do diretor de arte, pelo mesmo motivo: a foto do
  // angulo util pode estar na posicao 7 do anuncio.
  const photos = photoUrls.filter((u) => typeof u === "string" && /^https?:\/\//i.test(u)).slice(0, 8);
  if (!photos.length) throw new Error("Produto sem foto para analisar");

  const prompt = buildFotoIdeasPrompt({ title, desc, photoCount: photos.length });
  const userContent: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  for (const url of photos) userContent.push({ type: "image_url", image_url: { url } });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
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
        max_tokens: 2000,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Tempo limite das sugestoes de foto excedido apos 45 segundos");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const raw = await response.json();
  if (!response.ok) throw new Error(`Erro IA ${response.status}: ${JSON.stringify(raw)}`);

  return parseFotoIdeas(raw.choices?.[0]?.message?.content ?? "", photos.length);
}
