// Recebe os cards que a extensao leu da pagina de busca do Mercado Livre e grava
// como SourcingComparable - a mesma tabela do estudo de catalogo, lida depois por
// marketBand/evaluateCompetitiveness.
//
// Rota SEPARADA do browser-capture de propósito: aquela exige a cadeia de
// evidencia do estudo de 30 (foto confirmada, perfil confirmado, queries
// planejadas). A varredura nao tem foto nem perfil por construcao - o insumo e
// nome e custo. Relaxar a outra rota pra caber aqui enfraqueceria a garantia de
// quem ja depende dela.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth-token";
import { SCAN_PARSER_VERSION, SCAN_STUDY_TYPE } from "@/lib/opportunities/scan-constants";

export const dynamic = "force-dynamic";

const MAX_CARDS = 60;
const MAX_TEXTO = 2_000;

type CardEntrada = {
  id?: unknown; permalink?: unknown; title?: unknown; price?: unknown;
  position?: unknown; fullShipping?: unknown; freeShipping?: unknown;
  sellerId?: unknown; rawText?: unknown; sponsored?: unknown; bestSeller?: unknown;
  officialStore?: unknown; international?: unknown; shippingText?: unknown;
  semJuros?: unknown;
  soldQuantity?: unknown; logisticType?: unknown; priceBase?: unknown; source?: unknown;
  imageUrl?: unknown;
};

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function texto(valor: unknown, max = 300) {
  return String(valor ?? "").trim().slice(0, max);
}

function booleanoOuNulo(valor: unknown) {
  return typeof valor === "boolean" ? valor : null;
}

// Autenticacao por TOKEN do robo (mesmo de /api/images/robot-token): esta rota e
// chamada pelo robô de varredura, que roda no PC do operador e nao tem cookie de
// sessao. O projeto vem do proprio token, nao do contexto da requisicao.
async function projetoDoToken(request: Request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) return null;
  return String(payload.projectId);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const projectId = await projetoDoToken(request);
  if (!projectId) return jsonError("Token do robo invalido ou expirado.", 401);

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const itemId = texto(body?.itemId, 60);
  const sourceUrl = texto(body?.sourceUrl, 2_000);
  const researchLeaseGeneration = body?.researchLeaseGeneration;
  const cardsEntrada: CardEntrada[] = Array.isArray(body?.cards) ? body.cards : [];

  if (!itemId) return jsonError("Informe itemId.", 400);
  if (typeof researchLeaseGeneration !== "number" || !Number.isSafeInteger(researchLeaseGeneration) || researchLeaseGeneration < 1) {
    return jsonError("Atualize o robo de varredura e rode o comando novamente para identificar a sessao de coleta.", 409);
  }
  if (cardsEntrada.length > MAX_CARDS) return jsonError(`Maximo de ${MAX_CARDS} cards por captura.`, 413);

  const item = await prisma.sourcingItem.findFirst({
    where: { id: itemId, batch: { id, projectId, studyType: SCAN_STUDY_TYPE } },
    select: { id: true }
  });
  if (!item) return jsonError("Produto nao encontrado nesta varredura.", 404);

  // O update condicional adquire a trava da linha e valida a geracao do
  // claim. A transacao mantem a trava ate terminar cards e status, impedindo
  // que uma captura antiga sobrescreva o item retomado por outra sessao.
  const resultado = await prisma.$transaction(async (tx) => {
    const sessao = await tx.sourcingItem.updateMany({
      where: {
        id: item.id,
        batch: { id, projectId, studyType: SCAN_STUDY_TYPE },
        researchStatus: "running",
        researchLeaseGeneration
      },
      data: { researchLeaseStartedAt: new Date() }
    });
    if (sessao.count === 0) return null;

    // ZERO CARD E FALHA DE PARSER, NAO MERCADO VAZIO. Se o ML mudar o HTML, o
    // scraper devolve lista vazia sem erro - e um produto sem concorrente pareceria
    // "muito competitivo", o melhor negocio do mundo. Marcamos como retryable e
    // recusamos: e o modo de falha mais perigoso desta feature inteira.
    if (cardsEntrada.length === 0) {
      await tx.sourcingItem.update({
        where: { id: item.id },
        data: { researchStatus: "retryable", researchError: "captura sem nenhum card - possivel quebra do parser", researchLeaseStartedAt: null }
      });
      return { vazia: true, gravados: 0 };
    }

    const capturadoEm = new Date();
    let gravados = 0;

    for (const [indice, card] of cardsEntrada.entries()) {
      const permalink = texto(card.permalink, 2_000);
      const title = texto(card.title);
      const price = typeof card.price === "number" && Number.isFinite(card.price) && card.price > 0 ? card.price : null;
      if (!permalink || !title) continue;

      const data = {
        itemId: item.id,
        mlItemId: texto(card.id, 40) || null,
        permalink,
        title,
        price,
        sellerId: texto(card.sellerId, 40) || null,
        position: typeof card.position === "number" ? Math.trunc(card.position) : indice + 1,
        sponsored: booleanoOuNulo(card.sponsored),
        fullShipping: booleanoOuNulo(card.fullShipping),
        freeShipping: booleanoOuNulo(card.freeShipping),
        capturedAt: capturadoEm,
        // rawText carrega o "+5mil vendidos"; parserVersion diz com que leitor veio,
        // pra distinguir "mercado mudou" de "seletor mudou" numa divergencia futura.
        // Sinais sem coluna propria no schema vao no rawData. Full/frete/patrocinado
        // tem coluna; loja oficial, internacional e o texto de prazo nao - e criar
        // migration pra tres booleanos de leitura nao se paga.
        rawData: JSON.stringify({
          rawText: texto(card.rawText, MAX_TEXTO),
          // Vendas e logistica vem do payload de telemetria que o ML embute na
          // propria pagina de busca (printed_result). E o mesmo dado que
          // /sites/MLB/search devolveria - e que responde 403 pra esta aplicacao.
          soldQuantity: typeof card.soldQuantity === "number" && card.soldQuantity >= 0
            ? Math.trunc(card.soldQuantity) : null,
          logisticType: texto(card.logisticType, 40) || null,
          imageUrl: texto(card.imageUrl, 500) || null,
          priceBase: typeof card.priceBase === "number" && card.priceBase > 0 ? card.priceBase : null,
          source: texto(card.source, 20) || null,
          bestSeller: card.bestSeller === true,
          semJuros: card.semJuros === true,
          officialStore: card.officialStore === true,
          international: card.international === true,
          shippingText: texto(card.shippingText, 120),
          parserVersion: SCAN_PARSER_VERSION,
          sourceUrl
        })
      };

      await tx.sourcingComparable.upsert({
        where: { itemId_permalink: { itemId: item.id, permalink } },
        create: data,
        update: data
      });
      gravados += 1;
    }

    await tx.sourcingItem.update({
      where: { id: item.id },
      data: {
        researchStatus: gravados > 0 ? "done" : "retryable",
        researchError: gravados > 0 ? null : "nenhum card com titulo e link validos",
        researchLeaseStartedAt: null
      }
    });

    return { vazia: false, gravados };
  }, { maxWait: 10_000, timeout: 60_000 });
  if (!resultado) return jsonError("Esta sessao de coleta expirou ou o produto ja foi retomado. Nenhum resultado foi substituido.", 409);
  if (resultado.vazia) return jsonError("Nenhum card capturado. Isso e tratado como falha de leitura da pagina, nao como mercado vazio.", 422);
  return NextResponse.json({ ok: true, gravados: resultado.gravados, recebidos: cardsEntrada.length });
}
