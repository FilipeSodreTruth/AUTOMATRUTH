import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();
  const description = String(payload.description ?? "").trim();
  const link = String(payload.link ?? "").trim();

  if (description.length < 40) {
    return NextResponse.json({ ok: false, error: "Cole uma descricao com mais detalhes antes de salvar." }, { status: 400 });
  }

  const product = await prisma.productReview.findUniqueOrThrow({
    where: { id },
    include: { webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 } }
  });

  const latestResolved = fromJsonString<Record<string, unknown>>(product.webhookLogs[0]?.payload, {});
  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  const resolvedPayload = {
    ...latestResolved,
    row_id: product.rowId,
    dados_planilha: latestResolved.dados_planilha ?? sheet,
    descricao_do_link: description,
    descricao_do_link_origem: "manual",
    descricao_do_link_url: link
  };

  await prisma.webhookLog.create({
    data: {
      productReviewId: id,
      type: "curation_resolved",
      direction: "internal",
      payload: toJsonString(resolvedPayload),
      status: "success"
    }
  });

  await prisma.reviewDecision.create({
    data: {
      productReviewId: id,
      candidateId: null,
      decision: "manual_source",
      useTechnicalMl: "nao",
      useQuestionsMl: false,
      operatorNote: "Fonte manual salva para geracao de descricao."
    }
  });

  await prisma.productReview.update({
    where: { id },
    data: { status: "manual_source" }
  });

  // Proximo pendente SO do mesmo projeto (nao "trocar de projeto").
  const nextProduct = await prisma.productReview.findFirst({
    where: { status: "pending_review", id: { not: id }, projectId: product.projectId },
    orderBy: { createdAt: "asc" },
    select: { id: true }
  });

  return NextResponse.json({ ok: true, chars: description.length, status: "manual_source", nextProductId: nextProduct?.id ?? null });
}
