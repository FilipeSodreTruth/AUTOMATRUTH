// scripts/fill-photos-from-links-oba-oba-2.ts
//
// Pros 145 produtos de "Oba Oba Utilidades 2" (cmslwiwyq0030zhukyb7sq6gs),
// abre o "LinkAnuncio" (o link do FORNECEDOR/fabricante gravado na planilha
// original, mesmo que aparece no botao "Abrir link informado" da tela do
// produto - NAO e anuncio do Mercado Livre) e tenta achar a foto principal
// do produto na pagina (og:image / twitter:image / JSON-LD Product.image).
// Baixa e re-hospeda no nosso Storage (mesmo caminho de sempre) e grava como
// referencia PROPRIA da IA (aiReferenceImages/"own"). Best-effort: pagina sem
// meta de imagem, bloqueio de bot, timeout etc. viram "falhou" no relatorio -
// o usuario revisa manualmente essas depois.
//
// Uso:
//   npx tsx scripts/fill-photos-from-links-oba-oba-2.ts --dry
//   npx tsx scripts/fill-photos-from-links-oba-oba-2.ts
import { fetchImageBytes, normalizeImageUrl } from "../lib/image-rehost";
import { fromJsonString, toJsonString } from "../lib/json";
import { prisma } from "../lib/prisma";
import { safeFetch } from "../lib/safe-fetch";
import { uploadImage } from "../lib/supabase-storage";

const PROJECT_ID = "cmslwiwyq0030zhukyb7sq6gs";
const MAX_HTML_BYTES = 4_000_000;

function metaContent(html: string, attrValue: string): string | null {
  // Aceita ordem property/content OU content/property (varia por site).
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${attrValue}["'][^>]*content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${attrValue}["']`, "i")
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match?.[1]) return match[1];
  }
  return null;
}

function jsonLdImage(html: string): string | null {
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block[1].trim());
      const candidates = Array.isArray(parsed) ? parsed : parsed["@graph"] ? parsed["@graph"] : [parsed];
      for (const item of candidates) {
        const type = String(item?.["@type"] ?? "");
        if (!/product/i.test(type)) continue;
        const image = item.image;
        if (typeof image === "string" && image.trim()) return image.trim();
        if (Array.isArray(image) && image.length) {
          const first = image[0];
          if (typeof first === "string") return first;
          if (first?.url) return String(first.url);
        }
        if (image?.url) return String(image.url);
      }
    } catch {
      // JSON-LD malformado - ignora este bloco.
    }
  }
  return null;
}

function resolveUrl(candidate: string, pageUrl: string): string {
  try {
    return new URL(candidate, pageUrl).toString();
  } catch {
    return candidate;
  }
}

async function findProductImageUrl(pageUrl: string): Promise<string | null> {
  const res = await safeFetch(pageUrl, {
    headers: {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      accept: "text/html,application/xhtml+xml"
    }
  });
  if (!res.ok) return null;
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) return null;

  const reader = res.body?.getReader();
  let html = "";
  if (reader) {
    const decoder = new TextDecoder();
    let total = 0;
    while (total < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      html += decoder.decode(value, { stream: true });
    }
    await reader.cancel().catch(() => {});
  } else {
    html = await res.text();
  }

  const found = metaContent(html, "og:image") || metaContent(html, "twitter:image") || jsonLdImage(html);
  return found ? resolveUrl(found, pageUrl) : null;
}

async function main() {
  const dry = process.argv.includes("--dry");
  console.log(`Modo: ${dry ? "DRY-RUN (nada sera gravado)" : "GRAVANDO"}`);

  const products = await prisma.productReview.findMany({
    where: { projectId: PROJECT_ID },
    select: { id: true, sku: true, originalName: true, rawSpreadsheetData: true, aiReferenceImages: true }
  });
  console.log(`${products.length} produto(s) no projeto.`);

  let ok = 0;
  let semLink = 0;
  let jaTemFoto = 0;
  let falhou = 0;

  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    const label = `[${i + 1}/${products.length}] ${p.sku ?? "-"} - ${p.originalName}`;

    const existing = fromJsonString<string[]>(p.aiReferenceImages, []).filter((u) => typeof u === "string" && u.trim());
    if (existing.length) {
      jaTemFoto++;
      console.log(`${label} -> ja tem foto, pulando`);
      continue;
    }

    const sheet = fromJsonString<Record<string, unknown>>(p.rawSpreadsheetData, {});
    const link = String(sheet.LinkAnuncio ?? "").trim();
    if (!link || !/^https?:\/\//i.test(link)) {
      semLink++;
      console.log(`${label} -> sem link valido, pulando`);
      continue;
    }

    try {
      const imageUrl = await findProductImageUrl(link);
      if (!imageUrl) {
        falhou++;
        console.warn(`${label} -> nao achou foto na pagina (${link})`);
        continue;
      }

      if (dry) {
        ok++;
        console.log(`${label} -> acharia: ${imageUrl}`);
        continue;
      }

      const normalized = normalizeImageUrl(imageUrl);
      const fetched = await fetchImageBytes(normalized);
      let finalUrl: string;
      if (fetched) {
        try {
          const path = `${PROJECT_ID}/${p.id}/airef/0.${fetched.ext}`;
          const up = await uploadImage(path, fetched.bytes, fetched.contentType);
          finalUrl = up.publicUrl;
        } catch (uploadError) {
          // Storage fora do ar: a referencia nao PRECISA estar no nosso Storage -
          // o robo local baixa a URL direto de onde ela estiver. Usa o link
          // original em vez de falhar o produto inteiro.
          console.warn(`    (Storage indisponivel, usando link original direto: ${uploadError instanceof Error ? uploadError.message : uploadError})`);
          finalUrl = normalized;
        }
      } else {
        finalUrl = normalized;
      }

      await prisma.productReview.update({
        where: { id: p.id },
        data: { aiReferenceImages: toJsonString([finalUrl]), aiReferenceSource: "own" }
      });
      ok++;
      console.log(`${label} -> OK: ${finalUrl}`);
    } catch (error) {
      falhou++;
      console.error(`${label} -> ERRO: ${error instanceof Error ? error.message : error} (link: ${link})`);
    }
  }

  console.log(`\nConcluido. Foto encontrada: ${ok} | ja tinha foto: ${jaTemFoto} | sem link: ${semLink} | falhou (sem foto na pagina/erro): ${falhou}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
