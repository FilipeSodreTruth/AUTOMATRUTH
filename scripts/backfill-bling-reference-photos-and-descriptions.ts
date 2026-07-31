// scripts/backfill-bling-reference-photos-and-descriptions.ts
//
// Corrige produtos importados do Bling ANTES da mudanca que passou a
// gravar a foto como referencia de IA (em vez de "minhas fotos") e a
// buscar a descricao do produto. Roda UMA vez, idempotente - rodar de novo
// so mexe no que ainda estiver pendente.
//
// Uso (precisa do DATABASE_URL do ambiente certo):
//   npx tsx scripts/backfill-bling-reference-photos-and-descriptions.ts --dry
//   npx tsx scripts/backfill-bling-reference-photos-and-descriptions.ts
import { prisma } from "../lib/prisma";
import { fromJsonString, toJsonString } from "../lib/json";
import {
  getBlingProductDetail,
  extractBlingDescription,
  mergeBlingDescriptionIntoRawSpreadsheetData
} from "../lib/bling-import";

// So a importacao do Bling grava foto nesse caminho (rehostReviewImage,
// lib/bling-import.ts) - upload manual de "minhas fotos" grava em .../own/...,
// nunca .../bling.*. Usado pra nunca mexer em foto que o usuario confirmou
// manualmente depois da importacao.
const BLING_REHOST_PATTERN = /\/bling\.[a-z0-9]+$/i;

function hasDescriptionAlready(rawSpreadsheetData: string | null): boolean {
  const data = fromJsonString<Record<string, unknown>>(rawSpreadsheetData, {});
  return [
    data["Principais informações do produto"],
    data["Principais informacoes do produto"]
  ].some((v) => typeof v === "string" && v.trim());
}

// So retorna a URL quando o estado bate EXATAMENTE com "so o que o Bling
// trouxe, nunca foi tocado depois": useOwnImages ligado, exatamente 1 foto,
// e essa foto veio do rehost do Bling. Qualquer outra coisa (mais de 1 foto,
// ou uma foto que nao veio do Bling) e deixada quieta - risco de desfazer
// curadoria manual do usuario.
function singleBlingPhotoUrl(ownImages: string | null, useOwnImages: boolean): string | null {
  if (!useOwnImages) return null;
  const urls = fromJsonString<string[]>(ownImages, []).filter((u) => typeof u === "string" && u.trim());
  if (urls.length !== 1) return null;
  return BLING_REHOST_PATTERN.test(urls[0]) ? urls[0] : null;
}

function hasAiReferenceImages(aiReferenceImages: string | null): boolean {
  return fromJsonString<string[]>(aiReferenceImages, []).some((u) => typeof u === "string" && u.trim());
}

async function main() {
  const dry = process.argv.includes("--dry");

  const products = await prisma.productReview.findMany({
    where: { blingProductId: { not: null } },
    select: {
      id: true,
      projectId: true,
      blingProductId: true,
      originalName: true,
      ownImages: true,
      useOwnImages: true,
      aiReferenceImages: true,
      rawSpreadsheetData: true,
      // So corrigimos a foto quando NAO ha candidato ML confirmado vinculado -
      // se houver, o dono decidiu que a referencia deve vir do fluxo de
      // anuncio, nao do Bling (mesma regra de lib/bling-import.ts upsertOne).
      decisions: {
        where: { decision: "confirmed", candidateId: { not: null } },
        take: 1,
        select: { id: true }
      }
    }
  });

  let photoFixed = 0;
  let photoSkipped = 0;
  let descriptionFixed = 0;
  let descriptionSkipped = 0;
  let descriptionFetchFailed = 0;

  for (const product of products) {
    const photoUrl = singleBlingPhotoUrl(product.ownImages, product.useOwnImages);
    const hasConfirmedCandidate = product.decisions.length > 0;
    const needsPhotoFix = photoUrl != null && !hasAiReferenceImages(product.aiReferenceImages) && !hasConfirmedCandidate;
    if (needsPhotoFix) {
      photoFixed += 1;
      console.log(`[foto] ${dry ? "(dry) " : ""}${product.originalName} (${product.id}): move ${photoUrl} pra aiReferenceImages/own`);
      if (!dry) {
        await prisma.productReview.update({
          where: { id: product.id },
          data: {
            aiReferenceImages: toJsonString([photoUrl as string]),
            aiReferenceSource: "own",
            ownImages: null,
            useOwnImages: false,
            imageArtDirection: null,
            imageArtDirectionAt: null
          }
        });
      }
    } else {
      photoSkipped += 1;
    }

    if (hasDescriptionAlready(product.rawSpreadsheetData)) {
      descriptionSkipped += 1;
      continue;
    }
    if (!product.projectId) {
      descriptionSkipped += 1;
      continue;
    }
    try {
      const detail = await getBlingProductDetail(Number(product.blingProductId), product.projectId);
      if (!detail) {
        descriptionFetchFailed += 1;
        console.error(`[descricao] falha ao buscar detalhe do produto ${product.originalName} (${product.id}) no Bling - pulando.`);
        continue;
      }
      const description = extractBlingDescription(detail);
      if (!description) {
        descriptionSkipped += 1;
        continue;
      }
      descriptionFixed += 1;
      console.log(`[descricao] ${dry ? "(dry) " : ""}${product.originalName} (${product.id}): preenche a coluna de informacoes`);
      if (!dry) {
        await prisma.productReview.update({
          where: { id: product.id },
          data: {
            rawSpreadsheetData: mergeBlingDescriptionIntoRawSpreadsheetData(product.rawSpreadsheetData, description)
          }
        });
      }
    } catch (error) {
      descriptionFetchFailed += 1;
      console.error(`[descricao] erro ao processar descricao do produto ${product.originalName} (${product.id}): ${error instanceof Error ? error.message : error} - pulando.`);
    }
  }

  console.log(
    `\nFoto: ${photoFixed} corrigida(s), ${photoSkipped} pulada(s) (ja ok ou nao bate com o padrao do Bling).`
  );
  console.log(
    `Descricao: ${descriptionFixed} preenchida(s), ${descriptionSkipped} pulada(s) (ja tinham descricao ou o Bling nao trouxe nenhuma), ${descriptionFetchFailed} falha(s) ao buscar no Bling.`
  );
  if (dry) console.log("\n(dry) nada gravado. Rode sem --dry para aplicar.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
