import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { AUTH_TOKEN_VERSION, verifyToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";
import {
  opportunityPrerequisiteSelect,
  verifyOpportunityBrowserPrerequisites
} from "@/lib/opportunities/browser-prerequisites";
import { fetchMlOfficialItemEnrichment } from "@/lib/opportunities/ml-item-enrichment";

export const dynamic = "force-dynamic";

const JSON_MAX_BYTES = 262_144;
const MAX_CARDS = 60;
const MAX_CLOCK_SKEW_MS = 15 * 60 * 1000;
const BODY_KEYS = [
  "flowId", "itemId", "batchId", "projectId", "userId", "queryIndex",
  "queryText", "sourceUrl", "capturedAt", "photoEvidenceHash",
  "profileConfirmationHash", "prerequisiteHash", "cards"
];
const CARD_KEYS = [
  "id", "permalink", "title", "price", "position", "sponsored", "catalogListing",
  "fullShipping", "freeShipping", "sellerId", "rawText"
];

type PublicCard = {
  id: string;
  permalink: string;
  title: string;
  price: number;
  position: number;
  sponsored: boolean | null;
  catalogListing: boolean | null;
  fullShipping: boolean | null;
  freeShipping: boolean | null;
  sellerId: string | null;
  rawText: string;
};

type CaptureBody = {
  flowId: string;
  itemId: string;
  batchId: string;
  projectId: string;
  userId: string;
  photoEvidenceHash: string;
  profileConfirmationHash: string;
  prerequisiteHash: string;
  queryIndex: number;
  queryText: string;
  sourceUrl: string;
  capturedAt: Date;
  cards: PublicCard[];
};

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const bearer = /^Bearer ([^\s]+)$/.exec(request.headers.get("authorization") || "")?.[1] || "";
  const token = await verifyToken(bearer);
  if (token?.scope !== "extension_opportunity_research" || token.version !== AUTH_TOKEN_VERSION) {
    return jsonError("Token da extensao invalido ou expirado.", 401);
  }

  const body = await parseBody(request);
  if (!body) return jsonError("Payload de captura invalido.", 400);
  const { id } = await context.params;
  if (
    !token.sub || !token.projectId || !token.batchId || !token.itemId || !token.flowId ||
    !validHash(token.photoEvidenceHash) || !validHash(token.profileConfirmationHash) ||
    !validHash(token.prerequisiteHash) ||
    id !== token.itemId || body.itemId !== token.itemId || body.batchId !== token.batchId ||
    body.projectId !== token.projectId || body.userId !== token.sub || body.flowId !== token.flowId ||
    body.photoEvidenceHash !== token.photoEvidenceHash ||
    body.profileConfirmationHash !== token.profileConfirmationHash ||
    body.prerequisiteHash !== token.prerequisiteHash
  ) {
    return jsonError("Sessao da extensao nao corresponde ao fluxo.", 403);
  }

  const [user, item] = await Promise.all([
    prisma.user.findUnique({ where: { id: token.sub }, select: { id: true, role: true } }),
    prisma.sourcingItem.findFirst({
      where: {
        id: token.itemId,
        batchId: token.batchId,
        batch: {
          projectId: token.projectId,
          userId: token.sub,
          studyType: "catalog_opportunity"
        }
      },
      select: {
        ...opportunityPrerequisiteSelect,
        batch: { select: { id: true, projectId: true, userId: true, studyType: true, status: true } },
      }
    })
  ]);
  if (
    !user || user.id !== token.sub || user.role !== "admin" || !item ||
    item.id !== token.itemId || item.batchId !== token.batchId ||
    item.batch.projectId !== token.projectId || item.batch.userId !== token.sub ||
    item.batch.studyType !== "catalog_opportunity"
  ) {
    return jsonError("Sessao sem acesso ao estudo informado.", 403);
  }
  if (item.batch.status === "completed") {
    return jsonError("O estudo concluido precisa ser reaberto antes de registrar capturas.", 409);
  }
  const prerequisite = verifyOpportunityBrowserPrerequisites(item);
  if (!prerequisite ||
    prerequisite.photoEvidenceHash !== token.photoEvidenceHash ||
    prerequisite.profileConfirmationHash !== token.profileConfirmationHash ||
    prerequisite.prerequisiteHash !== token.prerequisiteHash
  ) {
    return NextResponse.json({
      ok: false,
      code: "stale_session",
      error: "A foto, o perfil ou as consultas mudaram. Inicie uma nova captura."
    }, { status: 409 });
  }
  const query = prerequisite.queries[body.queryIndex];
  if (!query || query.queryText !== body.queryText) {
    return jsonError("Sessao da extensao nao corresponde ao fluxo.", 403);
  }
  if (body.sourceUrl !== expectedSearchUrl(query.queryText)) {
    return jsonError("URL de pesquisa invalida.", 400);
  }
  if (body.cards.length === 0) {
    return NextResponse.json({
      ok: false,
      code: "no_visible_cards",
      error: "Nenhum anuncio visivel foi capturado. Tente novamente nesta mesma busca."
    }, { status: 422 });
  }

  const serverCapturedAt = new Date();
  const official = await fetchMlOfficialItemEnrichment(body.cards.map((card) => card.id));
  const officialSnapshot = {
    ...official.snapshot,
    capturedAt: serverCapturedAt.toISOString()
  };
  const officialRawPayload = JSON.stringify(officialSnapshot);
  const officialEvidenceKey = `ml:official-items:${item.id}:${query.id}`;
  const officialContentHash = createHash("sha256").update(JSON.stringify({
    source: "ml_official",
    evidenceKey: officialEvidenceKey,
    prerequisiteHash: body.prerequisiteHash,
    url: official.snapshot.endpoint,
    snapshot: officialSnapshot
  })).digest("hex");
  const enrichedCards = body.cards.map((card) => {
    const fields = official.fieldsById.get(card.id);
    return {
      ...card,
      sellerId: fields?.sellerId ?? null,
      catalogListing: fields?.catalogListing ?? null,
      fullShipping: fields?.fullShipping ?? null,
      freeShipping: fields?.freeShipping ?? null
    };
  });
  const rawSnapshot = {
    flowId: body.flowId,
    queryIndex: body.queryIndex,
    queryText: body.queryText,
    photoEvidenceHash: body.photoEvidenceHash,
    profileConfirmationHash: body.profileConfirmationHash,
    prerequisiteHash: body.prerequisiteHash,
    clientCapturedAt: body.capturedAt.toISOString(),
    cards: body.cards
  };
  const rawPayload = JSON.stringify(rawSnapshot);
  const evidenceKey = `ml:public-page:${item.id}:${query.id}`;
  const contentHash = createHash("sha256").update(JSON.stringify({
    source: "public_page",
    evidenceKey,
    url: body.sourceUrl,
    rawSnapshot
  })).digest("hex");

  try {
    const evidence = await prisma.$transaction(async (tx) => {
      const mutableBatch = await tx.sourcingBatch.findFirst({
        where: {
          id: item.batchId,
          projectId: token.projectId,
          userId: token.sub,
          studyType: "catalog_opportunity"
        },
        select: { id: true, status: true }
      });
      if (!mutableBatch) return { state: "conflict" as const };
      if (mutableBatch.status === "completed") return { state: "completed" as const };
      const existingEvidence = await tx.sourcingEvidence.findUnique({
        where: {
          batchId_evidenceKey_contentHash: {
            batchId: item.batchId,
            evidenceKey,
            contentHash
          }
        },
        select: { id: true }
      });
      if (existingEvidence) return existingEvidence;
      const saved = await tx.sourcingEvidence.upsert({
        where: {
          batchId_evidenceKey_contentHash: {
            batchId: item.batchId,
            evidenceKey,
            contentHash
          }
        },
        create: {
          batchId: item.batchId,
          itemId: item.id,
          queryId: query.id,
          source: "public_page",
          evidenceKey,
          url: body.sourceUrl,
          rawPayload,
          contentHash,
          prerequisiteHash: body.prerequisiteHash,
          capturedAt: serverCapturedAt,
          staleAt: null
        },
        update: {},
        select: { id: true }
      });
      await tx.sourcingEvidence.upsert({
        where: {
          batchId_evidenceKey_contentHash: {
            batchId: item.batchId,
            evidenceKey: officialEvidenceKey,
            contentHash: officialContentHash
          }
        },
        create: {
          batchId: item.batchId,
          itemId: item.id,
          queryId: query.id,
          source: "ml_official",
          evidenceKey: officialEvidenceKey,
          url: official.snapshot.endpoint,
          rawPayload: officialRawPayload,
          contentHash: officialContentHash,
          prerequisiteHash: body.prerequisiteHash,
          capturedAt: serverCapturedAt,
          staleAt: null
        },
        update: {}
      });
      for (const card of enrichedCards) {
        const existing = await tx.sourcingComparable.findUnique({
          where: { itemId_permalink: { itemId: item.id, permalink: card.permalink } },
          select: { id: true, reviewedAt: true }
        });
        const data = comparableData(item.id, query.id, card, serverCapturedAt);
        let comparableId: string;
        if (!existing) {
          const created = await tx.sourcingComparable.create({ data, select: { id: true } });
          comparableId = created.id;
        } else if (!existing.reviewedAt) {
          const { itemId: _itemId, queryId: _queryId, permalink: _permalink, ...refreshData } = data;
          await tx.sourcingComparable.update({ where: { id: existing.id }, data: refreshData });
          comparableId = existing.id;
        } else {
          comparableId = existing.id;
        }
        await tx.sourcingComparableQuery.upsert({
          where: { comparableId_queryId: { comparableId, queryId: query.id } },
          create: { comparableId, queryId: query.id, firstCapturedAt: serverCapturedAt },
          update: {}
        });
      }
      return saved;
    }, { isolationLevel: "Serializable" });

    if ("state" in evidence) {
      return jsonError(
        evidence.state === "completed"
          ? "O estudo foi concluido durante a captura; reabra-o antes de registrar novos dados."
          : "O estudo mudou durante a captura; recarregue e tente novamente.",
        409
      );
    }
    return NextResponse.json({
      ok: true,
      queryIndex: body.queryIndex,
      captured: body.cards.length,
      evidenceId: evidence.id,
      officialStatus: official.snapshot.status
    });
  } catch {
    return jsonError("Falha ao registrar a captura publica.", 500);
  }
}

async function parseBody(request: Request): Promise<CaptureBody | null> {
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  if (!contentType.startsWith("application/json")) return null;
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0 || length > JSON_MAX_BYTES) return null;
  }
  const text = await request.text().catch(() => "");
  if (!text || new TextEncoder().encode(text).byteLength > JSON_MAX_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || !exactKeys(value, BODY_KEYS)) return null;
  if (
    !boundedId(value.flowId) || !boundedId(value.itemId) || !boundedId(value.batchId) ||
    !boundedId(value.projectId) || !boundedId(value.userId) ||
    !validHash(value.photoEvidenceHash) || !validHash(value.profileConfirmationHash) ||
    !validHash(value.prerequisiteHash) ||
    !Number.isInteger(value.queryIndex) || (value.queryIndex as number) < 0 || (value.queryIndex as number) > 4 ||
    !boundedText(value.queryText, 1, 200) || !boundedText(value.sourceUrl, 1, 2048) ||
    !Array.isArray(value.cards) || value.cards.length > MAX_CARDS
  ) return null;
  const capturedAt = typeof value.capturedAt === "string" ? new Date(value.capturedAt) : new Date(NaN);
  if (!Number.isFinite(capturedAt.getTime()) || Math.abs(Date.now() - capturedAt.getTime()) > MAX_CLOCK_SKEW_MS) return null;
  const cards: PublicCard[] = [];
  const positions = new Set<number>();
  for (const rawCard of value.cards) {
    const card = normalizeCard(rawCard);
    if (!card || positions.has(card.position)) return null;
    positions.add(card.position);
    cards.push(card);
  }
  return {
    flowId: value.flowId,
    itemId: value.itemId,
    batchId: value.batchId,
    projectId: value.projectId,
    userId: value.userId,
    photoEvidenceHash: value.photoEvidenceHash,
    profileConfirmationHash: value.profileConfirmationHash,
    prerequisiteHash: value.prerequisiteHash,
    queryIndex: value.queryIndex as number,
    queryText: value.queryText,
    sourceUrl: value.sourceUrl,
    capturedAt,
    cards
  };
}

function normalizeCard(value: unknown): PublicCard | null {
  if (!isRecord(value) || !exactKeys(value, CARD_KEYS)) return null;
  if (!/^MLB\d{1,20}$/.test(String(value.id)) || !boundedText(value.title, 1, 300) ||
    typeof value.price !== "number" || !Number.isFinite(value.price) || value.price < 0 || value.price > 1_000_000 ||
    !Number.isInteger(value.position) || (value.position as number) <= 0 || (value.position as number) > 60 ||
    !triState(value.sponsored) || !triState(value.catalogListing) ||
    !triState(value.fullShipping) || !triState(value.freeShipping) ||
    !(value.sellerId === null || /^\d{1,30}$/.test(String(value.sellerId))) ||
    !boundedText(value.rawText, 0, 2_000)
  ) return null;
  const permalink = normalizePermalink(value.permalink, String(value.id));
  if (!permalink) return null;
  return {
    id: String(value.id),
    permalink,
    title: value.title,
    price: value.price,
    position: value.position as number,
    sponsored: value.sponsored === true ? true : null,
    catalogListing: value.catalogListing as boolean | null,
    fullShipping: value.fullShipping as boolean | null,
    freeShipping: value.freeShipping as boolean | null,
    sellerId: value.sellerId === null ? null : String(value.sellerId),
    rawText: value.rawText
  };
}

function normalizePermalink(value: unknown, itemId: string) {
  if (typeof value !== "string" || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.hash ||
      (host !== "mercadolivre.com.br" && !host.endsWith(".mercadolivre.com.br"))) return null;
    const directId = url.pathname.match(/(?:^|\/)MLB-?(\d+)(?:\b|[-/])/i)?.[1];
    if (directId && `MLB${directId}` !== itemId) return null;
    if (!directId && !/^\/p(?:\/|$)/i.test(url.pathname)) return null;
    url.search = "";
    return url.toString();
  } catch {
    return null;
  }
}

function expectedSearchUrl(query: string) {
  return `https://lista.mercadolivre.com.br/${encodeURIComponent(query.trim()).replace(/%20/g, "-")}`;
}

function comparableData(itemId: string, queryId: string, card: PublicCard, capturedAt: Date) {
  return {
    itemId,
    queryId,
    mlItemId: card.id,
    permalink: card.permalink,
    title: card.title,
    price: card.price,
    sellerId: card.sellerId,
    position: card.position,
    sponsored: card.sponsored,
    catalogListing: card.catalogListing,
    fullShipping: card.fullShipping,
    freeShipping: card.freeShipping,
    rawData: JSON.stringify(card),
    capturedAt
  };
}

function exactKeys(value: Record<string, unknown>, expected: string[]) {
  const keys = Object.keys(value);
  return keys.length === expected.length && keys.every((key) => expected.includes(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,191}$/.test(value);
}

function boundedText(value: unknown, min: number, max: number): value is string {
  return typeof value === "string" && value.length >= min && value.length <= max;
}

function triState(value: unknown) {
  return value === null || typeof value === "boolean";
}

function validHash(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
