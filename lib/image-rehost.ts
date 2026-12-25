// Helpers para aceitar foto por LINK e re-hospedar no nosso Storage. Resolve o
// caso Google Drive (link "view" nao e imagem direta) e garante que a IA/robo
// leiam uma URL publica nossa (nao dependem do fetcher do provedor).

import { safeFetch } from "./safe-fetch";

const EXT_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif"
};

// Link do Google Drive ("file/d/ID/view", "open?id=ID", "uc?id=ID") -> download direto.
export function normalizeImageUrl(raw: string): string {
  const url = String(raw ?? "").trim();
  const drive = url.match(/drive\.google\.com\/(?:file\/d\/|uc\?(?:[^]*?&)?id=|open\?(?:[^]*?&)?id=)([a-zA-Z0-9_-]{10,})/);
  if (drive) return `https://drive.google.com/uc?export=download&id=${drive[1]}`;
  return url;
}

// Baixa a imagem no SERVIDOR (link ja normalizado). Retorna bytes + tipo, ou null
// se nao baixar / nao for imagem / for grande demais (chamador cai no fallback).
export async function fetchImageBytes(url: string): Promise<{ bytes: Uint8Array; contentType: string; ext: string } | null> {
  try {
    // safeFetch barra SSRF (loopback/metadata/IP interno) e segue redirects revalidando.
    const res = await safeFetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
    });
    let contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const binary = contentType === "application/octet-stream";
    if (!res.ok || (!binary && !contentType.startsWith("image/")) || Number(res.headers.get("content-length")) > 30_000_000) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    // 30MB: foto de camera profissional chega a ~17-25MB (caso real Cutelaria,
    // 16.8MB via Drive). O consumidor normaliza para JPEG ~1MB na sequencia
    // (lib/image-normalize), entao o teto alto vale so para o download.
    if (!bytes.byteLength || bytes.byteLength > 30_000_000) return null;
    if (binary) {
      // Drive e alguns CDNs usam um tipo genérico. Só aceitar fotos decodificáveis.
      const { default: sharp } = await import("sharp");
      const image = sharp(bytes, { limitInputPixels: 80_000_000, failOn: "error" });
      const { format } = await image.metadata();
      contentType = "image/" + format;
      if (!Object.hasOwn(EXT_BY_TYPE, contentType)) return null;
      await image.resize(1, 1).raw().toBuffer();
    }
    return { bytes, contentType, ext: EXT_BY_TYPE[contentType] || "png" };
  } catch {
    return null;
  }
}

// Baixa a imagem do link e re-hospeda no nosso Storage, devolvendo a URL publica
// (com cache-bust, porque o mesmo `path` e reescrito quando a foto e trocada).
// Mais confiavel que guardar o link do usuario: a IA e o robo leem uma URL nossa,
// e resolve o caso Google Drive.
//
// Devolve `null` quando o servidor NAO conseguiu provar que a origem e uma imagem
// publica (link privado, pagina HTML, URL assinada expirada, destino bloqueado
// pelo guard anti-SSRF do fetchImageBytes). Ate 2026-09-09 o fallback devolvia o
// proprio link cru; essa URL ia pro banco e depois pro otimizador do Next, que
// respondia 403/timeout em producao (ver spec 2026-09-08-validacao-urls-imagem).
// Quem chama deve recusar a gravacao quando vier `null`.
//
// Import dinamico do Storage/normalize de proposito: este modulo tambem exporta
// helpers puros (normalizeImageUrl) usados fora do caminho de upload, e nao vale
// arrastar as credenciais do Supabase pra todo mundo que so quer normalizar url.
export async function rehostImageUrl(url: string, path: string): Promise<string | null> {
  const fetched = await fetchImageBytes(url);
  if (!fetched) return null;
  const [{ normalizeForUpload }, { uploadImage }] = await Promise.all([
    import("./image-normalize"),
    import("./supabase-storage")
  ]);
  const img = await normalizeForUpload(fetched.bytes, fetched.contentType, fetched.ext);
  const up = await uploadImage(path.replace(/\.[a-z0-9]+$/i, "." + img.ext), img.bytes, img.contentType);
  // O cache-bust agora vem do proprio uploadObject (`?v=`), que precisa dele
  // para o cache longo do Storage. Antes era feito aqui.
  return up.publicUrl;
}
