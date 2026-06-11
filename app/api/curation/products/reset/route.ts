import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST() {
  const result = await prisma.$transaction(async (tx) => {
    const webhookLogs = await tx.webhookLog.deleteMany({ where: { productReviewId: { not: null } } });
    const products = await tx.productReview.deleteMany();
    return { webhookLogs: webhookLogs.count, products: products.count };
  });

  return NextResponse.json({ ok: true, ...result });
}
