import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();
  const titleSeo = String(payload.titleSeo ?? "").trim();
  const descriptionHtml = String(payload.descriptionHtml ?? "").trim();

  const latest = await prisma.aiGeneration.findFirst({
    where: { productReviewId: id },
    orderBy: { createdAt: "desc" }
  });

  if (latest) {
    await prisma.aiGeneration.update({
      where: { id: latest.id },
      data: {
        titleSeo,
        descriptionHtml,
        status: "ai_generated"
      }
    });
  } else {
    await prisma.aiGeneration.create({
      data: {
        productReviewId: id,
        titleSeo,
        descriptionHtml,
        status: "ai_generated"
      }
    });
  }

  await prisma.productReview.update({
    where: { id },
    data: { status: "ai_generated" }
  });

  return NextResponse.json({ ok: true });
}
