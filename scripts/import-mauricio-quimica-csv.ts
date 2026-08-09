// scripts/import-mauricio-quimica-csv.ts
//
// Importacao pontual: le o CSV "Mauricio_Quimica_modelo_Automatruth_com_fotos"
// (mesmo formato canonico da tela /import, com uma coluna extra "Fotos do
// Produto" com links do Google Drive separados por " | ") e cria os
// ProductReview no projeto "Mauricio Quimica", reaproveitando o MESMO pipeline
// da tela de importacao (lib/curation-engine + lib/ml-lookup) mais o rehost de
// imagem usado no /api/products/[id]/ai-reference-images (lib/image-rehost +
// lib/supabase-storage): cada foto do Drive vira referencia PROPRIA da IA
// (aiReferenceImages / aiReferenceSource="own") em TODOS os produtos, para o
// robo de imagens usar como base ao gerar as 4 fotos do anuncio.
//
// Uso:
//   npx tsx scripts/import-mauricio-quimica-csv.ts --dry            (so mostra o que faria)
//   npx tsx scripts/import-mauricio-quimica-csv.ts                  (grava de verdade)
//   npx tsx scripts/import-mauricio-quimica-csv.ts --from 10        (comeca na linha 10, pula as ja importadas)
//   npx tsx scripts/import-mauricio-quimica-csv.ts --skip-photos    (cria/atualiza produto, NAO tenta subir foto -
//                                                                     usado quando o Storage esta com a cota
//                                                                     estourada; rodar scripts/backfill depois)
import fs from "node:fs";
import {
  buildMlLookupRequest,
  buildPersistenceFromResolvedPayload,
  normalizeSpreadsheetRow,
  resolveMlLookupToImportPayload
} from "../lib/curation-engine";
import { executeMlLookup } from "../lib/ml-lookup";
import { fetchImageBytes, normalizeImageUrl } from "../lib/image-rehost";
import { toJsonString } from "../lib/json";
import { prisma } from "../lib/prisma";
import { checkProhibitedProduct, prohibitedMarketplacesOf } from "../lib/prohibited-products";
import { uploadImage } from "../lib/supabase-storage";

const CSV_PATH =
  "/Users/filipesodredasilva/Downloads/Mauricio_Quimica_modelo_Automatruth_com_fotos - Mauricio_Quimica_modelo_Automatruth_com_fotos.csv.csv";
const PROJECT_ID = "cmsi4po4i023rwn6nec1ceoo4"; // projeto "Mauricio Quimica" (vazio, ERP bling)
const PHOTOS_COLUMN = "Fotos do Produto";

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && next === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += char;
  }
  row.push(cell);
  rows.push(row);
  return rows.filter((cells) => cells.some((v) => v.trim() !== ""));
}

function readRows(): { row: Record<string, string>; photos: string[] }[] {
  const text = fs.readFileSync(CSV_PATH, "utf8");
  const matrix = parseDelimited(text, ",");
  const header = matrix[0].map((h) => h.trim());
  const dataRows = matrix.slice(1);
  return dataRows
    .map((cells) => {
      const row: Record<string, string> = {};
      header.forEach((name, index) => { row[name] = (cells[index] ?? "").trim(); });
      const photos = String(row[PHOTOS_COLUMN] ?? "")
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean);
      return { row, photos };
    })
    .filter(({ row }) => row["Código SKU"] || row["Nome do Produto"]);
}

async function rehostReferencePhotos(projectId: string, productReviewId: string, links: string[]): Promise<string[]> {
  const urls: string[] = [];
  let i = 0;
  for (const raw of links) {
    const url = normalizeImageUrl(raw);
    const fetched = await fetchImageBytes(url);
    if (fetched) {
      const path = `${projectId}/${productReviewId}/airef/${i++}.${fetched.ext}`;
      const up = await uploadImage(path, fetched.bytes, fetched.contentType);
      urls.push(up.publicUrl);
    } else {
      // Nao baixou (Drive pediu confirmacao de virus, link quebrado, etc.): guarda
      // o link cru mesmo assim, igual ao fallback do endpoint de referencia manual.
      urls.push(url);
      console.warn(`    [foto] falhou baixar, guardando link cru: ${url}`);
    }
  }
  return urls;
}

async function processRow(
  row: Record<string, string>,
  photos: string[],
  dry: boolean,
  skipPhotos: boolean,
  index: number,
  total: number
) {
  const label = `[${index + 1}/${total}] ${row["Código SKU"]} - ${row["Nome do Produto"]}`;
  const normalized = normalizeSpreadsheetRow(row);

  const prohibitedMatches = checkProhibitedProduct(normalized.Nome, normalized.DescricaoCliente, normalized.TipoProduto);
  if (prohibitedMatches.length) {
    const marketplaces = prohibitedMarketplacesOf(prohibitedMatches).join(",");
    const reason = prohibitedMatches
      .map((m) => `${m.category}: "${m.term}"`)
      .filter((v, i, list) => list.indexOf(v) === i)
      .join("; ");
    console.log(`${label} -> PROIBIDO (${marketplaces}): ${reason}`);
    if (dry) return;
    const resolvedPayload = resolveMlLookupToImportPayload(row, {});
    const { productData } = buildPersistenceFromResolvedPayload(resolvedPayload);
    const product = await prisma.productReview.upsert({
      where: { projectId_rowId: { projectId: PROJECT_ID, rowId: productData.rowId } },
      create: { ...productData, project: { connect: { id: PROJECT_ID } }, status: "prohibited", prohibitedMarketplaces: marketplaces, prohibitedReason: reason },
      update: { ...productData, project: { connect: { id: PROJECT_ID } }, status: "prohibited", prohibitedMarketplaces: marketplaces, prohibitedReason: reason, candidates: { deleteMany: {} } }
    });
    await prisma.webhookLog.create({
      data: {
        productReviewId: product.id,
        type: "ml_lookup_skipped",
        direction: "internal",
        payload: toJsonString({ reason: "prohibited", marketplaces, matches: prohibitedMatches, row: normalized }),
        status: "success"
      }
    });
    await attachPhotos(product.id, photos, dry, skipPhotos);
    return;
  }

  const lookupRequest = buildMlLookupRequest(row);
  const mlPayload = await executeMlLookup(lookupRequest);
  const resolvedPayload = resolveMlLookupToImportPayload(row, mlPayload);
  const { productData, candidates } = buildPersistenceFromResolvedPayload(resolvedPayload);

  console.log(`${label} -> ${candidates.length} candidato(s), score=${resolvedPayload.score_escolhido}, confianca=${resolvedPayload.nivel_confianca}, fotos=${photos.length}`);
  if (dry) return;

  const product = await prisma.productReview.upsert({
    where: { projectId_rowId: { projectId: PROJECT_ID, rowId: productData.rowId } },
    create: { ...productData, project: { connect: { id: PROJECT_ID } }, candidates: { create: candidates } },
    update: { ...productData, project: { connect: { id: PROJECT_ID } }, candidates: { deleteMany: {}, create: candidates } },
    include: { candidates: true }
  });

  await prisma.webhookLog.create({
    data: {
      productReviewId: product.id,
      type: "ml_lookup",
      direction: "internal",
      payload: toJsonString(lookupRequest),
      response: toJsonString(mlPayload),
      status: "success"
    }
  });
  await prisma.webhookLog.create({
    data: {
      productReviewId: product.id,
      type: "curation_resolved",
      direction: "internal",
      payload: toJsonString(resolvedPayload),
      status: "success"
    }
  });

  await attachPhotos(product.id, photos, dry, skipPhotos);
}

async function attachPhotos(productReviewId: string, photos: string[], dry: boolean, skipPhotos: boolean) {
  if (!photos.length || dry) return;
  if (skipPhotos) {
    console.log(`    [foto] pulado por --skip-photos (${photos.length} link(s) pendente(s) - rodar backfill depois)`);
    return;
  }
  const urls = await rehostReferencePhotos(PROJECT_ID, productReviewId, photos);
  await prisma.productReview.update({
    where: { id: productReviewId },
    data: { aiReferenceImages: toJsonString(urls), aiReferenceSource: "own" }
  });
  console.log(`    [foto] ${urls.length} foto(s) salvas como referencia da IA`);
}

function argValue(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

async function main() {
  const dry = process.argv.includes("--dry");
  const skipPhotos = process.argv.includes("--skip-photos");
  const from = Math.max(1, Number(argValue("from") ?? "1"));
  const rows = readRows();
  console.log(`${rows.length} linha(s) no CSV. Modo: ${dry ? "DRY-RUN (nada sera gravado)" : "GRAVANDO"}${skipPhotos ? " (SEM fotos - --skip-photos)" : ""}${from > 1 ? ` a partir da linha ${from}` : ""}`);
  console.log(`Projeto destino: ${PROJECT_ID}`);

  let ok = 0;
  let failed = 0;
  for (let i = from - 1; i < rows.length; i++) {
    const { row, photos } = rows[i];
    try {
      await processRow(row, photos, dry, skipPhotos, i, rows.length);
      ok++;
    } catch (error) {
      failed++;
      console.error(`[${i + 1}/${rows.length}] ERRO em ${row["Código SKU"]} - ${row["Nome do Produto"]}:`, error instanceof Error ? error.message : error);
    }
  }

  console.log(`\nConcluido. OK: ${ok}  Falhas: ${failed}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
