// scripts/backfill-mauricio-quimica-reference-photos.ts
//
// Backfill pontual: na importacao de 2026-08-06 (scripts/import-mauricio-quimica-csv.ts)
// as fotos de referencia (coluna "Fotos do Produto" do CSV, links do Google Drive)
// nao subiram pro Supabase Storage porque a cota de egress estava estourada
// (402 exceed_egress_quota - ver HANDOFF.md, sessao 2026-08-06 a 09). Agora que a
// cota resetou (confirmado com upload/download de teste real), este script sobe
// so as fotos que ainda faltam - NAO refaz lookup no ML nem mexe em candidatos/
// decisao (diferente de rodar o import de novo, que reconsultaria a API do ML e
// substituiria os candidatos de todo mundo).
//
// So processa produto com aiReferenceImages ainda NULO (idempotente - pode rodar
// de novo sem duplicar).
//
// Uso:
//   npx tsx scripts/backfill-mauricio-quimica-reference-photos.ts [--dry]
import fs from "node:fs";
import { fetchImageBytes, normalizeImageUrl } from "../lib/image-rehost";
import { toJsonString } from "../lib/json";
import { prisma } from "../lib/prisma";
import { uploadImage } from "../lib/supabase-storage";

const CSV_PATH =
  "/Users/filipesodredasilva/Downloads/Mauricio_Quimica_modelo_Automatruth_com_fotos - Mauricio_Quimica_modelo_Automatruth_com_fotos.csv.csv";
const PROJECT_ID = "cmsi4po4i023rwn6nec1ceoo4"; // projeto "Mauricio Quimica"
const PHOTOS_COLUMN = "Fotos do Produto";
const SKU_COLUMN = "Código SKU";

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

function readRows(): { sku: string; name: string; photos: string[] }[] {
  const text = fs.readFileSync(CSV_PATH, "utf8");
  const matrix = parseDelimited(text, ",");
  const header = matrix[0].map((h) => h.trim());
  return matrix.slice(1).map((cells) => {
    const row: Record<string, string> = {};
    header.forEach((name, index) => { row[name] = (cells[index] ?? "").trim(); });
    const photos = String(row[PHOTOS_COLUMN] ?? "").split("|").map((s) => s.trim()).filter(Boolean);
    return { sku: row[SKU_COLUMN], name: row["Nome do Produto"], photos };
  }).filter((r) => r.sku);
}

async function rehostReferencePhotos(productReviewId: string, links: string[]): Promise<{ urls: string[]; failed: number }> {
  const urls: string[] = [];
  let failed = 0;
  let i = 0;
  for (const raw of links) {
    const url = normalizeImageUrl(raw);
    const fetched = await fetchImageBytes(url);
    if (fetched) {
      const path = `${PROJECT_ID}/${productReviewId}/airef/${i++}.${fetched.ext}`;
      const up = await uploadImage(path, fetched.bytes, fetched.contentType);
      urls.push(up.publicUrl);
    } else {
      urls.push(url);
      failed++;
    }
  }
  return { urls, failed };
}

async function main() {
  const dry = process.argv.includes("--dry");
  const rows = readRows();
  console.log(`${rows.length} linha(s) no CSV. Modo: ${dry ? "DRY-RUN" : "GRAVANDO"}`);

  let done = 0, skippedJaTinha = 0, skippedSemProduto = 0, skippedSemFoto = 0, comFalhaDownload = 0;
  for (const r of rows) {
    const product = await prisma.productReview.findFirst({
      where: { projectId: PROJECT_ID, sku: r.sku },
      select: { id: true, aiReferenceImages: true },
    });
    if (!product) { console.log(`SKU ${r.sku} (${r.name}): produto nao encontrado no projeto - pulando.`); skippedSemProduto++; continue; }
    if (product.aiReferenceImages) { skippedJaTinha++; continue; }
    if (!r.photos.length) { console.log(`SKU ${r.sku} (${r.name}): sem foto no CSV - pulando.`); skippedSemFoto++; continue; }

    console.log(`SKU ${r.sku} (${r.name}): subindo ${r.photos.length} foto(s)...`);
    if (dry) { done++; continue; }

    const { urls, failed } = await rehostReferencePhotos(product.id, r.photos);
    if (failed) comFalhaDownload += failed;
    await prisma.productReview.update({
      where: { id: product.id },
      data: { aiReferenceImages: toJsonString(urls), aiReferenceSource: "own" },
    });
    console.log(`  -> ${urls.length} salva(s)${failed ? ` (${failed} mantida(s) como link cru - download falhou)` : ""}`);
    done++;
  }

  console.log(`\nConcluido. Processados: ${done}  Ja tinham foto: ${skippedJaTinha}  Sem produto: ${skippedSemProduto}  Sem foto no CSV: ${skippedSemFoto}  Downloads falhos (mantido link cru): ${comFalhaDownload}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
