// scripts/migrate-oba-oba-to-project-2.ts
//
// Clona os 145 produtos de "Oba Oba Utilidades" (projeto antigo,
// cmshevs4o01bj13jz9f90r090) para "Oba Oba Utilidades 2" (projeto novo,
// cmslwiwyq0030zhukyb7sq6gs) - mesmo banco, so troca de "pasta" (Project).
// Motivo: o Storage do Supabase antigo esta bloqueado (cota de egress
// estourada, ago/2026); o app aponta pra um Storage novo agora, entao fotos
// novas so funcionam em produtos criados/existentes DEPOIS da troca. Como o
// texto (titulo/descricao) ja gerado NAO depende de Storage, migramos o
// produto + candidato ML + decisao + geracao de IA, e resetamos tudo que e
// de imagem (o usuario vai gerar foto de novo, agora que funciona).
//
// Uso:
//   npx tsx scripts/migrate-oba-oba-to-project-2.ts --dry
//   npx tsx scripts/migrate-oba-oba-to-project-2.ts
import { prisma } from "../lib/prisma";

const OLD_PROJECT_ID = "cmshevs4o01bj13jz9f90r090";
const NEW_PROJECT_ID = "cmslwiwyq0030zhukyb7sq6gs";

async function main() {
  const dry = process.argv.includes("--dry");
  console.log(`Modo: ${dry ? "DRY-RUN (nada sera gravado)" : "GRAVANDO"}`);

  const oldProducts = await prisma.productReview.findMany({
    where: { projectId: OLD_PROJECT_ID },
    include: {
      candidates: true,
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 }
    },
    orderBy: { createdAt: "asc" }
  });
  console.log(`${oldProducts.length} produto(s) no projeto antigo.`);

  let criados = 0;
  let comDecisao = 0;
  let comDescricao = 0;

  for (let i = 0; i < oldProducts.length; i++) {
    const old = oldProducts[i];
    const label = `[${i + 1}/${oldProducts.length}] ${old.sku ?? "-"} - ${old.originalName}`;

    if (dry) {
      criados++;
      if (old.decisions[0]) comDecisao++;
      const ai = old.aiGenerations[0];
      if (ai?.titleSeo && ai?.descriptionHtml) comDescricao++;
      console.log(`${label} -> migraria (decisao: ${old.decisions[0]?.decision ?? "nenhuma"}, descricao: ${ai?.titleSeo ? "sim" : "nao"}, candidatos: ${old.candidates.length})`);
      continue;
    }

    const sharedFields = {
        sku: old.sku,
        originalName: old.originalName,
        normalizedName: old.normalizedName,
        gtin: old.gtin,
        brand: old.brand,
        price: old.price,
        cost: old.cost,
        stock: old.stock,
        ncm: old.ncm,
        productType: old.productType,
        relationType: old.relationType,
        parentSku: old.parentSku,
        cloneParentData: old.cloneParentData,
        shareParentDescription: old.shareParentDescription,
        rawSpreadsheetData: old.rawSpreadsheetData,
        enrichedFields: old.enrichedFields,
        linkParse: old.linkParse,
        scoreChosen: old.scoreChosen,
        confidenceLevel: old.confidenceLevel,
        status: old.status,
        prohibitedMarketplaces: old.prohibitedMarketplaces,
        prohibitedReason: old.prohibitedReason
        // Tudo de imagem (manualPhotoUrl, referencePhotoUrls, aiReferenceImages,
        // aiReferenceSource, ownImages, useOwnImages, imageGenApproved,
        // imageGenError, imageArtDirection*) e tudo de export/precificacao
        // (mlSuggestedPrice*, bling/olistExported*) fica no default (null/false) -
        // e estado do PROCESSO antigo, nao dado do produto em si.
    };

    // Upsert em vez de create: um produto (SKU 1701) ja existe no projeto novo
    // (o usuario criou manualmente pra testar upload de foto) - nesse caso so
    // atualiza os campos de texto, sem tocar em foto/imagem ja subida.
    const newProduct = await prisma.productReview.upsert({
      where: { projectId_rowId: { projectId: NEW_PROJECT_ID, rowId: old.rowId } },
      create: { project: { connect: { id: NEW_PROJECT_ID } }, rowId: old.rowId, ...sharedFields },
      update: sharedFields
    });
    const isNewRow = newProduct.createdAt.getTime() === newProduct.updatedAt.getTime();
    if (!isNewRow) console.log(`    (produto ja existia no projeto novo - so atualizando texto, imagem preservada)`);

    // So clona candidato/decisao/geracao se o produto AINDA nao tiver nenhum -
    // evita duplicar se o script for rodado de novo, ou no caso do SKU 1701
    // que ja existia (pode ja ter alguma coisa propria feita manualmente).
    const [existingCandidateCount, existingDecisionCount, existingAiCount] = await Promise.all([
      prisma.mercadoLivreCandidate.count({ where: { productReviewId: newProduct.id } }),
      prisma.reviewDecision.count({ where: { productReviewId: newProduct.id } }),
      prisma.aiGeneration.count({ where: { productReviewId: newProduct.id } })
    ]);

    // Clona TODOS os candidatos (nao so o confirmado) - preserva a busca no ML
    // ja feita, inclusive pros 36 produtos ainda sem decisao (o operador
    // escolhe direto no projeto novo, sem re-buscar).
    const candidateIdMap = new Map<string, string>();
    for (const oldCandidate of existingCandidateCount ? [] : old.candidates) {
      const newCandidate = await prisma.mercadoLivreCandidate.create({
        data: {
          productReview: { connect: { id: newProduct.id } },
          sourceType: oldCandidate.sourceType,
          mlProductId: oldCandidate.mlProductId,
          mlItemId: oldCandidate.mlItemId,
          title: oldCandidate.title,
          name: oldCandidate.name,
          permalink: oldCandidate.permalink,
          imageUrl: oldCandidate.imageUrl,
          categoryId: oldCandidate.categoryId,
          categoryName: oldCandidate.categoryName,
          domainId: oldCandidate.domainId,
          domainName: oldCandidate.domainName,
          brand: oldCandidate.brand,
          gtin: oldCandidate.gtin,
          price: oldCandidate.price,
          attributes: oldCandidate.attributes,
          pictures: oldCandidate.pictures,
          score: oldCandidate.score,
          confidenceLevel: oldCandidate.confidenceLevel,
          flags: oldCandidate.flags,
          warnings: oldCandidate.warnings,
          conflicts: oldCandidate.conflicts,
          matches: oldCandidate.matches,
          rawData: oldCandidate.rawData
        }
      });
      candidateIdMap.set(oldCandidate.id, newCandidate.id);
    }

    const oldDecision = existingDecisionCount ? null : old.decisions[0];
    let newDecisionId: string | null = null;
    if (oldDecision) {
      const newDecision = await prisma.reviewDecision.create({
        data: {
          productReview: { connect: { id: newProduct.id } },
          candidate: oldDecision.candidateId && candidateIdMap.has(oldDecision.candidateId)
            ? { connect: { id: candidateIdMap.get(oldDecision.candidateId)! } }
            : undefined,
          decision: oldDecision.decision,
          useTechnicalMl: oldDecision.useTechnicalMl,
          useQuestionsMl: oldDecision.useQuestionsMl,
          operatorNote: oldDecision.operatorNote,
          status: oldDecision.status
        }
      });
      newDecisionId = newDecision.id;
      comDecisao++;
    }

    const oldAi = existingAiCount ? null : old.aiGenerations[0];
    if (oldAi) {
      await prisma.aiGeneration.create({
        data: {
          productReview: { connect: { id: newProduct.id } },
          decision: newDecisionId ? { connect: { id: newDecisionId } } : undefined,
          titleSeo: oldAi.titleSeo,
          descriptionHtml: oldAi.descriptionHtml,
          promptUsed: oldAi.promptUsed,
          status: oldAi.status,
          operatorInstruction: oldAi.operatorInstruction,
          rawResponse: oldAi.rawResponse,
          approvedById: oldAi.approvedById,
          approvedByEmail: oldAi.approvedByEmail,
          approvedAt: oldAi.approvedAt
        }
      });
      if (oldAi.titleSeo && oldAi.descriptionHtml) comDescricao++;
    }

    criados++;
    console.log(`${label} -> migrado (candidatos: ${old.candidates.length}, decisao: ${oldDecision ? "sim" : "nao"}, descricao: ${oldAi?.titleSeo ? "sim" : "nao"})`);
  }

  console.log(`\nConcluido. Produtos migrados: ${criados} | com decisao: ${comDecisao} | com descricao: ${comDescricao}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
