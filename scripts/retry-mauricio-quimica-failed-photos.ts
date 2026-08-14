// scripts/retry-mauricio-quimica-failed-photos.ts
//
// Segunda passada do backfill-mauricio-quimica-reference-photos.ts. A causa das
// 142 falhas NAO foi throttling do Drive (retry com delay recuperou 0/142) - e
// que essas fotos sao HEIC (fotos de iPhone) e o Google Drive serve o download
// com Content-Type "application/octet-stream" em vez de "image/heic", entao o
// filtro de `fetchImageBytes` (lib/image-rehost.ts, so aceita content-type
// image/*) rejeitava tudo. Confirmado manualmente: bytes batem com assinatura
// ISO Media HEIF (ftyp), `file` reconhece como HEIC real de iPhone.
//
// Este script baixa os bytes DIRETO (sem o filtro de content-type), detecta
// HEIC pela assinatura ("ftyp" nos primeiros 12 bytes) e converte pra JPEG
// com `sips` (nativo do macOS - por isso este script SO roda numa Mac, igual
// ao robo de imagens) antes de subir pro Storage.
//
// Uso:
//   npx tsx scripts/retry-mauricio-quimica-failed-photos.ts [--dry] [--delay-ms 800]
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toJsonString } from "../lib/json";
import { prisma } from "../lib/prisma";
import { uploadImage } from "../lib/supabase-storage";

const PROJECT_ID = "cmsi4po4i023rwn6nec1ceoo4"; // projeto "Mauricio Quimica"

function argValue(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isHeic(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const box = Buffer.from(bytes.slice(4, 12)).toString("ascii");
  return box.startsWith("ftyp") && /heic|heix|hevc|mif1|msf1/i.test(box);
}

function heicToJpeg(bytes: Uint8Array): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), "heic-conv-"));
  const src = join(dir, "in.heic");
  const dest = join(dir, "out.jpg");
  try {
    writeFileSync(src, bytes);
    execFileSync("sips", ["-s", "format", "jpeg", src, "--out", dest], { stdio: "pipe" });
    return new Uint8Array(readFileSync(dest));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function downloadDriveBytesRaw(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
      redirect: "follow",
    });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.byteLength || bytes.byteLength > 30_000_000) return null;
    return bytes;
  } catch {
    return null;
  }
}

async function main() {
  const dry = process.argv.includes("--dry");
  const delayMs = Number(argValue("delay-ms") ?? "800");

  const onlySku = argValue("only-sku");
  const products = await prisma.productReview.findMany({
    where: { projectId: PROJECT_ID, aiReferenceImages: { not: null }, ...(onlySku ? { sku: onlySku } : {}) },
    select: { id: true, sku: true, originalName: true, aiReferenceImages: true },
  });

  let produtosComPendencia = 0;
  let fotosRetentadas = 0;
  let fotosRecuperadas = 0;
  let aindaFalhou = 0;
  let i = 0;

  for (const p of products) {
    let urls: string[];
    try { urls = JSON.parse(p.aiReferenceImages || "[]"); } catch { continue; }
    const pendingIdx = urls.map((u, idx) => ({ u, idx })).filter(({ u }) => u.includes("drive.google.com"));
    if (!pendingIdx.length) continue;

    produtosComPendencia++;
    console.log(`SKU ${p.sku} (${p.originalName}): ${pendingIdx.length} foto(s) pendente(s).`);
    if (dry) continue;

    let changed = false;
    for (const { u, idx } of pendingIdx) {
      fotosRetentadas++;
      await sleep(delayMs);
      const raw = await downloadDriveBytesRaw(u);
      if (!raw) { console.log(`  -> ainda falhou (download): ${u}`); aindaFalhou++; continue; }

      let bytes = raw;
      let ext = "jpg";
      let contentType = "image/jpeg";
      if (isHeic(raw)) {
        try {
          bytes = heicToJpeg(raw);
          console.log(`  -> era HEIC, convertido pra JPEG (${bytes.byteLength} bytes)`);
        } catch (e) {
          console.log(`  -> era HEIC mas sips falhou: ${e instanceof Error ? e.message : e}`);
          aindaFalhou++;
          continue;
        }
      } else if (raw.length > 4 && raw[0] === 0x89 && raw[1] === 0x50) {
        ext = "png"; contentType = "image/png";
      } else if (!(raw[0] === 0xff && raw[1] === 0xd8)) {
        // Nem JPEG nem PNG nem HEIC reconhecido - provavelmente ainda e HTML de erro.
        console.log(`  -> ainda falhou (nao e imagem reconhecida): ${u}`);
        aindaFalhou++;
        continue;
      }

      const path = `${PROJECT_ID}/${p.id}/airef/retry2-${i++}.${ext}`;
      const up = await uploadImage(path, bytes, contentType);
      urls[idx] = up.publicUrl;
      changed = true;
      fotosRecuperadas++;
      console.log(`  -> recuperada: ${up.publicUrl}`);
    }
    if (changed) {
      await prisma.productReview.update({ where: { id: p.id }, data: { aiReferenceImages: toJsonString(urls) } });
    }
  }

  console.log(`\nConcluido. Produtos com pendencia: ${produtosComPendencia}  Fotos re-tentadas: ${fotosRetentadas}  Recuperadas: ${fotosRecuperadas}  Ainda falhou: ${aindaFalhou}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
