import { NextResponse } from "next/server";

import { verifyToken } from "@/lib/auth-token";
import {
  extractMlListingIdFromPermalink,
  isMercadoLivreCatalogPermalink,
  isSafeMercadoLivrePermalink,
  normalizeMlItemId
} from "@/lib/ml-competitor-url";
import {
  type BrowserCompetitorSelection,
  upsertCuratedCompetitorSelections
} from "@/lib/pricing-competitor-set";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const token = new URL(request.url).searchParams.get("token") || "";
  const tokenPayload = await verifyToken(token);
  if (
    tokenPayload?.scope !== "extension_pricing_competitors" ||
    tokenPayload.competitorMode !== "select"
  ) {
    return NextResponse.json({ ok: false, error: "Token da extensao invalido ou expirado." }, { status: 401 });
  }

  const body = await readBody(request);
  if (!body) {
    return NextResponse.json({ ok: false, error: "Payload invalido." }, { status: 400 });
  }

  const { id } = await context.params;
  if (
    !tokenPayload.sub ||
    !tokenPayload.projectId ||
    !tokenPayload.productReviewId ||
    !tokenPayload.flowId ||
    tokenPayload.productReviewId !== id ||
    tokenPayload.flowId !== body.flowId
  ) {
    return NextResponse.json({ ok: false, error: "Sessao da extensao nao corresponde ao fluxo." }, { status: 403 });
  }

  const [product, user] = await Promise.all([
    prisma.productReview.findUnique({
      where: { id },
      include: { project: true }
    }),
    prisma.user.findUnique({
      where: { id: tokenPayload.sub },
      select: { id: true, email: true, name: true, role: true, theme: true, clientAccountId: true }
    })
  ]);
  if (
    !product ||
    !product.project ||
    !user ||
    product.id !== tokenPayload.productReviewId ||
    product.projectId !== tokenPayload.projectId ||
    product.project.id !== tokenPayload.projectId ||
    product.relationType === "variation" ||
    user.id !== tokenPayload.sub ||
    !(await ensureProjectAccess(user, product.project))
  ) {
    return NextResponse.json({ ok: false, error: "Sessao sem acesso ao produto informado." }, { status: 403 });
  }

  const selections = normalizeSelections(body.selections);
  await upsertCuratedCompetitorSelections({
    rootProductId: product.id,
    actor: { id: user.id, email: user.email },
    flowId: body.flowId,
    selections
  });

  return NextResponse.json({
    ok: true,
    imported: selections.length,
    rootProductId: product.id
  });
}

async function readBody(request: Request): Promise<{ flowId: string; selections: unknown[] } | null> {
  try {
    const payload = await request.json() as { flowId?: unknown; selections?: unknown };
    if (typeof payload.flowId !== "string" || !Array.isArray(payload.selections)) return null;
    return { flowId: payload.flowId, selections: payload.selections };
  } catch {
    return null;
  }
}

function normalizeSelections(input: unknown[]): BrowserCompetitorSelection[] {
  const seen = new Set<string>();
  const selections: BrowserCompetitorSelection[] = [];

  for (const rawSelection of input) {
    const selection = normalizeSelection(rawSelection);
    if (!selection || seen.has(selection.mlItemId)) continue;
    seen.add(selection.mlItemId);
    selections.push(selection);
    if (selections.length === 30) break;
  }

  return selections;
}

function normalizeSelection(value: unknown): BrowserCompetitorSelection | null {
  if (!isRecord(value)) return null;
  const permalink = stringValue(value.permalink);
  if (!permalink || !isSafeMercadoLivrePermalink(permalink)) return null;

  const directItemId = extractMlListingIdFromPermalink(permalink);
  const metadataItemId = extractMetadataItemId(value);
  const submittedItemId = normalizeMlItemId(value.id ?? value.mlItemId);
  const mlItemId = isMercadoLivreCatalogPermalink(permalink)
    ? metadataItemId
    : directItemId || metadataItemId || submittedItemId;
  if (!mlItemId || (directItemId && submittedItemId && directItemId !== submittedItemId)) return null;

  const seller = isRecord(value.seller) ? value.seller : null;
  return {
    mlItemId,
    sellerId: stringValue(seller?.id ?? value.seller_id ?? value.sellerId),
    catalogProductId: stringValue(value.catalog_product_id ?? value.catalogProductId),
    title: stringValue(value.title),
    permalink,
    imageUrl: stringValue(value.thumbnail ?? value.secure_thumbnail ?? value.imageUrl),
    price: numberValue(value.price),
    attributes: jsonValue(value.attributes),
    rawData: JSON.stringify(value)
  };
}

function extractMetadataItemId(value: Record<string, unknown>) {
  const rawData = recordValue(value.rawData ?? value.raw_data);
  const metadata = recordValue(value.metadata);
  return normalizeMlItemId(
    value.item_id ??
    value.itemId ??
    rawData?.item_id ??
    rawData?.itemId ??
    metadata?.item_id ??
    metadata?.itemId
  );
}

function recordValue(value: unknown): Record<string, unknown> | null {
  if (isRecord(value)) return value;
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown) {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();
  return text || undefined;
}

function numberValue(value: unknown) {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function jsonValue(value: unknown) {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return value.trim() || undefined;
  return JSON.stringify(value);
}
