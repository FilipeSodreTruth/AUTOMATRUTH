// Baixa a MESMA foto de referencia de dois jeitos: fetch simples vs os headers
// do worker (accept: avif/webp). Se o conteudo mudar, achamos o culpado.
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { fromJsonString } from "../lib/json";

const WORKER_HEADERS = {
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
};

async function baixar(url: string, headers?: Record<string, string>) {
  const res = await fetch(url, headers ? { headers: { ...headers, referer: new URL(url).origin + "/" } } : undefined);
  const buf = Buffer.from(await res.arrayBuffer());
  return { ct: res.headers.get("content-type"), len: buf.length, magic: buf.subarray(0, 16).toString("hex"), ftyp: buf.subarray(4, 12).toString("latin1") };
}

async function main() {
  const p = await prisma.productReview.findFirst({
    where: { sku: "FPIC", imageGenError: { contains: "Invalid image", mode: "insensitive" } },
    select: { aiReferenceImages: true, referencePhotoUrls: true, manualPhotoUrl: true }
  });
  const url = [
    ...fromJsonString<string[]>(p?.aiReferenceImages ?? null, []),
    ...fromJsonString<string[]>(p?.referencePhotoUrls ?? null, []),
    ...(p?.manualPhotoUrl ? [p.manualPhotoUrl] : [])
  ][0];
  if (!url) { console.log("sem ref"); return; }
  console.log(`URL: ${url}\n`);
  const simples = await baixar(url);
  const worker = await baixar(url, WORKER_HEADERS);
  console.log(`fetch SIMPLES : ct=${simples.ct}  bytes=${simples.len}  magic=${simples.magic.slice(0, 24)}  ftyp="${simples.ftyp}"`);
  console.log(`fetch do WORKER: ct=${worker.ct}  bytes=${worker.len}  magic=${worker.magic.slice(0, 24)}  ftyp="${worker.ftyp}"`);
  console.log(`\nIGUAIS? ${simples.magic === worker.magic && simples.len === worker.len ? "SIM" : "NAO - O HEADER MUDA O ARQUIVO ENTREGUE"}`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
