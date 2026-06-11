import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { candidatesFromPayload, productDataFromPayload } from "@/lib/ml-import";

export async function POST(request: Request) {
  const payload = await request.json();
  const productData = productDataFromPayload(payload);
  const candidates = candidatesFromPayload(payload);

  const product = await prisma.productReview.upsert({
    where: { rowId: productData.rowId },
    create: {
      ...productData,
      candidates: { create: candidates }
    },
    update: {
      ...productData,
      candidates: {
        deleteMany: {},
        create: candidates
      }
    },
    include: { candidates: true }
  });

  await prisma.webhookLog.create({
    data: {
      productReviewId: product.id,
      type: "product_import",
      direction: "inbound",
      payload: toJsonString(payload),
      status: "success"
    }
  });

  return NextResponse.json({ ok: true, productReviewId: product.id, candidates: product.candidates.length });
}
