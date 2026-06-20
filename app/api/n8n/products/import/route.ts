import { NextResponse } from "next/server";
import { toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { candidatesFromPayload, productDataFromPayload } from "@/lib/ml-import";

export async function POST(request: Request) {
  const payload = await request.json();
  const productData = productDataFromPayload(payload);
  const candidates = candidatesFromPayload(payload);

  // Caminho legado do n8n: produtos sem projeto (projectId null). rowId deixou de
  // ser unico global, entao busca-e-atualiza no escopo sem projeto (em vez de upsert).
  const existing = await prisma.productReview.findFirst({
    where: { rowId: productData.rowId, projectId: null },
    select: { id: true }
  });
  const product = existing
    ? await prisma.productReview.update({
        where: { id: existing.id },
        data: { ...productData, candidates: { deleteMany: {}, create: candidates } },
        include: { candidates: true }
      })
    : await prisma.productReview.create({
        data: { ...productData, candidates: { create: candidates } },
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
