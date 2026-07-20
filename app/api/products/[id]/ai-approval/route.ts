import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();
  const status = payload.status === "ai_approved" ? "ai_approved" : "ai_rejected";

  // O texto que esta na tela vem junto: aprovar tambem salva a ultima edicao,
  // senao a alteracao so vivia no estado do componente e sumia ao trocar de produto.
  const titleSeo = payload.titleSeo === undefined ? undefined : String(payload.titleSeo ?? "").trim();
  const descriptionHtml = payload.descriptionHtml === undefined ? undefined : String(payload.descriptionHtml ?? "").trim();

  const latest = await prisma.aiGeneration.findFirst({ where: { productReviewId: id }, orderBy: { createdAt: "desc" } });
  if (latest) {
    await prisma.aiGeneration.update({
      where: { id: latest.id },
      data: {
        status,
        ...(titleSeo !== undefined ? { titleSeo } : {}),
        ...(descriptionHtml !== undefined ? { descriptionHtml } : {})
      }
    });
  } else if (titleSeo || descriptionHtml) {
    await prisma.aiGeneration.create({
      data: {
        productReviewId: id,
        titleSeo: titleSeo ?? "",
        descriptionHtml: descriptionHtml ?? "",
        status
      }
    });
  }

  await prisma.productReview.update({ where: { id }, data: { status } });
  return NextResponse.json({ ok: true, status });
}
