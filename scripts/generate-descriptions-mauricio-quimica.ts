// scripts/generate-descriptions-mauricio-quimica.ts
//
// Gera titulo SEO + descricao HTML pros 77 produtos do projeto "Mauricio
// Quimica" (importados sem correspondencia confirmada no ML - ver
// scripts/import-mauricio-quimica-csv.ts). Como nenhum candidato do ML foi
// confirmado por um humano ainda (regra do projeto: dado do ML so e usado
// apos decisao humana), este script NAO escolhe candidato nenhum - grava uma
// decisao "manual_source" usando a PROPRIA descricao que o cliente mandou na
// planilha (rawSpreadsheetData.DescricaoCliente), o mesmo caminho que
// app/api/products/[id]/manual-ml-description/route.ts grava quando o
// operador cola uma descricao manualmente. Depois roda a mesma geracao de IA
// de app/api/products/generate-all/route.ts (sem a parte de variacoes - este
// projeto so tem "Produto Simples").
//
// Uso:
//   npx tsx scripts/generate-descriptions-mauricio-quimica.ts --dry
//   npx tsx scripts/generate-descriptions-mauricio-quimica.ts
import { buildProductCopyPrompt, generateCopyWithAi, observeProductPhotos } from "../lib/ai-copy";
import { resolveCopyPhotoUrls } from "../lib/candidate-media";
import { fromJsonString, toJsonString } from "../lib/json";
import { prisma } from "../lib/prisma";
import { findTitlePatternExamples } from "../lib/title-pattern-reference";

const PROJECT_ID = "cmsi4po4i023rwn6nec1ceoo4";

async function ensureManualSourceDecision(productId: string, rawSpreadsheetData: string | null, dry: boolean) {
  const sheet = fromJsonString<Record<string, unknown>>(rawSpreadsheetData, {});
  const description = String(sheet.DescricaoCliente ?? "").trim();
  if (description.length < 40) return { ok: false, reason: "Descricao do cliente curta demais (<40 chars)." };
  if (dry) return { ok: true };

  const resolvedPayload = {
    row_id: sheet.RowId,
    dados_planilha: sheet,
    descricao_do_link: description,
    descricao_do_link_origem: "manual",
    descricao_do_link_url: ""
  };

  await prisma.webhookLog.create({
    data: {
      productReviewId: productId,
      type: "curation_resolved",
      direction: "internal",
      payload: toJsonString(resolvedPayload),
      status: "success"
    }
  });
  await prisma.reviewDecision.create({
    data: {
      productReviewId: productId,
      candidateId: null,
      decision: "manual_source",
      useTechnicalMl: "nao",
      useQuestionsMl: false,
      operatorNote: "Fonte manual: descricao do cliente na planilha (import em lote, sem correspondencia ML confirmada)."
    }
  });
  await prisma.productReview.update({ where: { id: productId }, data: { status: "manual_source" } });
  return { ok: true };
}

async function main() {
  const dry = process.argv.includes("--dry");
  console.log(`Modo: ${dry ? "DRY-RUN (nada sera gravado)" : "GRAVANDO"}`);

  const productsNoDecision = await prisma.productReview.findMany({
    where: { projectId: PROJECT_ID, decisions: { none: {} } },
    select: { id: true, sku: true, originalName: true, rawSpreadsheetData: true }
  });
  console.log(`${productsNoDecision.length} produto(s) sem decisao ainda.`);

  let decisaoOk = 0;
  let decisaoFalhou = 0;
  for (const p of productsNoDecision) {
    const result = await ensureManualSourceDecision(p.id, p.rawSpreadsheetData, dry);
    if (result.ok) decisaoOk++;
    else {
      decisaoFalhou++;
      console.warn(`[decisao] pulado ${p.sku} - ${p.originalName}: ${result.reason}`);
    }
  }
  console.log(`Decisao "fonte manual" criada: ${decisaoOk} | pulados: ${decisaoFalhou}`);
  if (dry) return;

  const products = await prisma.productReview.findMany({
    where: {
      projectId: PROJECT_ID,
      decisions: { some: { decision: { in: ["confirmed", "partial_reference", "visual_reference", "manual_source"] } } }
    },
    include: {
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
      webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" }, take: 1 }
    },
    orderBy: { createdAt: "asc" }
  });
  console.log(`\n${products.length} produto(s) elegivel(is) para gerar copy.`);

  let gerados = 0;
  let pulados = 0;
  let falharam = 0;

  for (let i = 0; i < products.length; i++) {
    const product = products[i];
    const label = `[${i + 1}/${products.length}] ${product.sku} - ${product.originalName}`;
    const existing = product.aiGenerations[0];
    if (existing?.titleSeo && existing?.descriptionHtml && ["ai_generated", "ai_approved"].includes(existing.status)) {
      pulados++;
      console.log(`${label} -> ja gerado, pulando`);
      continue;
    }

    const photoUrls = resolveCopyPhotoUrls(product);
    const visualObservation = photoUrls.length ? await observeProductPhotos(product.originalName, photoUrls) : "";
    const fallbackPhotos = photoUrls.length && !visualObservation ? photoUrls : [];
    const titlePatternExamples = await findTitlePatternExamples(PROJECT_ID, product.originalName, product.id).catch(() => []);
    const prompt = buildProductCopyPrompt(
      product,
      "Gerar titulo SEO e descricao HTML para exportacao Bling apos revisao humana em lote.",
      undefined,
      [],
      null,
      { visualObservation, hasPhotos: fallbackPhotos.length > 0, titlePatternExamples }
    );

    const aiGeneration = await prisma.aiGeneration.create({
      data: { productReviewId: product.id, decisionId: product.decisions[0]?.id || null, promptUsed: prompt, status: "ai_pending" }
    });
    await prisma.productReview.update({ where: { id: product.id }, data: { status: "ai_pending" } });

    try {
      const result = await generateCopyWithAi(prompt, fallbackPhotos);
      await prisma.aiGeneration.update({
        where: { id: aiGeneration.id },
        data: { titleSeo: result.titleSeo, descriptionHtml: result.descriptionHtml, rawResponse: result.rawResponse, status: "ai_generated" }
      });
      await prisma.productReview.update({ where: { id: product.id }, data: { status: "ai_generated" } });
      gerados++;
      console.log(`${label} -> OK: "${result.titleSeo}"`);
    } catch (error) {
      falharam++;
      const message = error instanceof Error ? error.message : "Erro desconhecido";
      await prisma.aiGeneration.update({
        where: { id: aiGeneration.id },
        data: { rawResponse: JSON.stringify({ error: message }), status: "ai_rejected" }
      });
      await prisma.productReview.update({ where: { id: product.id }, data: { status: "ai_rejected" } });
      console.error(`${label} -> ERRO: ${message}`);
    }
  }

  console.log(`\nConcluido. Gerados: ${gerados}  Ja existiam: ${pulados}  Falharam: ${falharam}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
