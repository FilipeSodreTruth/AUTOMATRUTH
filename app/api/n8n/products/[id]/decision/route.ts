import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { fetchCandidateDescription } from "@/lib/ml-description";
import { prisma } from "@/lib/prisma";
import { getSetting, sendWebhook } from "@/lib/webhooks";

const statusByDecision: Record<string, string> = {
  confirmed: "confirmed",
  visual_reference: "visual_reference",
  partial_reference: "partial_reference",
  ignored: "ignored_ml",
  rejected: "ignored_ml"
};

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const payload = await request.json();

  const product = await prisma.productReview.findUniqueOrThrow({ where: { id } });
  const decision = await prisma.reviewDecision.create({
    data: {
      productReviewId: id,
      candidateId: payload.candidateId || null,
      decision: payload.decision,
      useTechnicalMl: payload.useTechnicalMl ?? "nao",
      useQuestionsMl: Boolean(payload.useQuestionsMl),
      operatorNote: payload.operatorNote || null
    }
  });

  const nextStatus = statusByDecision[payload.decision] ?? "reviewing";
  await prisma.productReview.update({ where: { id }, data: { status: nextStatus } });

  // Sem descricao de fonte ainda? Busca via API ML a descricao do anuncio
  // vinculado (anuncio direto, descricao curta do catalogo ou anuncio vencedor).
  let descriptionFetched = false;
  if (payload.candidateId && ["confirmed", "partial_reference", "visual_reference"].includes(payload.decision)) {
    try {
      const latestLog = await prisma.webhookLog.findFirst({
        where: { productReviewId: id, type: "curation_resolved" },
        orderBy: { createdAt: "desc" }
      });
      const latestResolved = fromJsonString<Record<string, unknown>>(latestLog?.payload, {});
      const hasDescription = String(latestResolved.descricao_do_link ?? "").trim().length >= 40;
      if (!hasDescription) {
        const candidate = await prisma.mercadoLivreCandidate.findUnique({ where: { id: payload.candidateId } });
        const fetched = candidate ? await fetchCandidateDescription(candidate) : null;
        if (fetched) {
          const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
          await prisma.webhookLog.create({
            data: {
              productReviewId: id,
              type: "curation_resolved",
              direction: "internal",
              status: "success",
              payload: toJsonString({
                ...latestResolved,
                row_id: product.rowId,
                dados_planilha: latestResolved.dados_planilha ?? sheet,
                descricao_do_link: fetched.description,
                descricao_do_link_origem: "ml_api",
                descricao_do_link_url: fetched.url,
                descricao_do_link_titulo: candidate?.title ?? candidate?.name ?? ""
              })
            }
          });
          descriptionFetched = true;
        }
      }
    } catch {
      // sem token ML ou API indisponivel: a decisao segue valendo sem descricao
    }
  }

  const setting = await getSetting();
  const outboundPayload = {
    ...payload,
    productReviewId: id,
    rowId: product.rowId,
    decisionId: decision.id
  };
  const webhook = await sendWebhook({
    type: "decision",
    productReviewId: id,
    envUrl: process.env.N8N_WEBHOOK_DECISION_URL,
    settingUrl: setting.decisionWebhookUrl,
    payload: outboundPayload
  });

  // Proximo pendente SO do mesmo projeto (antes pegava de qualquer projeto e
  // "trocava de projeto" ao pular/decidir).
  const nextProduct = await prisma.productReview.findFirst({
    where: { status: "pending_review", id: { not: id }, projectId: product.projectId },
    orderBy: { createdAt: "asc" },
    select: { id: true }
  });

  return NextResponse.json({ ok: true, decisionId: decision.id, status: nextStatus, descriptionFetched, nextProductId: nextProduct?.id ?? null, webhook });
}
