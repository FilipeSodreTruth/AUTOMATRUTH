import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();
  const status = payload.status === "ai_approved" ? "ai_approved" : "ai_rejected";
  const latest = await prisma.aiGeneration.findFirst({ where: { productReviewId: id }, orderBy: { createdAt: "desc" } });
  if (latest) await prisma.aiGeneration.update({ where: { id: latest.id }, data: { status } });
  await prisma.productReview.update({ where: { id }, data: { status } });
  return NextResponse.json({ ok: true, status });
}
