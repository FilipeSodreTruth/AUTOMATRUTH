import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const payload = await request.json();
  const productResultId = String(payload.productResultId || "");
  const competitors = Array.isArray(payload.competitors) ? payload.competitors : [];

  if (!productResultId) {
    return NextResponse.json({ ok: false, error: "productResultId obrigatorio." }, { status: 400 });
  }

  const result = await prisma.pricingProductResult.findUnique({
    where: { id: productResultId },
    include: { competitors: true }
  });
  if (!result) {
    return NextResponse.json({ ok: false, error: "Resultado de precificacao nao encontrado." }, { status: 404 });
  }

  const rows = competitors
    .map(mapBrowserCompetitor)
    .filter((item: ReturnType<typeof mapBrowserCompetitor>) => item.mlItemId)
    .slice(0, 30);

  if (rows.length) {
    for (const item of rows) {
      const existing = result.competitors.find((competitor) => competitor.mlItemId === item.mlItemId);
      const data = {
        sellerId: item.sellerId,
        title: item.title,
        price: item.price,
        permalink: item.permalink,
        imageUrl: item.imageUrl,
        categoryId: item.categoryId,
        freeShipping: item.freeShipping,
        listingTypeId: item.listingTypeId,
        isValidForPricing: false,
        reviewStatus: "pending",
        suspectReason: null,
        rawData: item.rawData
      };

      if (existing) {
        await prisma.pricingCompetitor.update({ where: { id: existing.id }, data });
      } else {
        await prisma.pricingCompetitor.create({
          data: {
            pricingProductResultId: productResultId,
            mlItemId: item.mlItemId,
            ...data
          }
        });
      }
    }
  }

  return NextResponse.json({ ok: true, imported: rows.length });
}

function mapBrowserCompetitor(item: any) {
  return {
    mlItemId: stringValue(item.id ?? item.item_id),
    sellerId: stringValue(item.seller?.id ?? item.seller_id),
    title: stringValue(item.title),
    price: numberOrNull(item.price),
    permalink: stringValue(item.permalink),
    imageUrl: stringValue(item.thumbnail ?? item.secure_thumbnail),
    categoryId: stringValue(item.category_id),
    freeShipping: Boolean(item.shipping?.free_shipping),
    listingTypeId: stringValue(item.listing_type_id),
    rawData: toJsonString(item) || undefined
  };
}

function numberOrNull(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function stringValue(value: unknown) {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();
  return text || undefined;
}
