import { ROLE_DEFAULTS, type ImageComplexity } from "@/lib/image-roles";

export type OpenAiImageUsage = { total: number | null; input: number | null; output: number | null; inputText?: number | null; inputImage?: number | null };
// referenceUrl = a foto que REALMENTE foi baixada (pode nao ser a primeira da lista).
export type OpenAiImageResult = { pngBytes: Uint8Array; usage: OpenAiImageUsage; referenceUrl: string; referenceUrls: string[] };

const BROWSER_HEADERS: Record<string, string> = {
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
};

// Nenhuma das fotos de referencia pode ser baixada pelo servidor (ex.: host com
// WAF anti-bot devolvendo 403/444 para o IP do datacenter). E deterministico:
// re-tentar nao resolve, entao o chamador trata como erro permanente.
export class ReferenceDownloadError extends Error {
  readonly attempts: string[];
  constructor(message: string, attempts: string[]) {
    super(message);
    this.name = "ReferenceDownloadError";
    this.attempts = attempts;
  }
}

// Foto de usuario NUNCA vai crua para a OpenAI: celulares modernos geram JPEG
// "MPO" (HDR/gain map), EXIF de 10KB+ e perfis P3 que o decodificador da API
// recusa ("Invalid image file or mode"; caso real 2026-08-11, Cutelaria Fio de
// Ouro). A normalizacao canonicaliza para JPEG sRGB (lib/image-normalize, a
// mesma usada no upload); bytes que o sharp nao abrir seguem crus.
async function fetchReference(url: string, doFetch: typeof fetch): Promise<{ blob: Blob; name: string }> {
  let referer = "";
  try { referer = new URL(url).origin + "/"; } catch { /* url invalida */ }
  const res = await doFetch(url, { headers: { ...BROWSER_HEADERS, ...(referer ? { referer } : {}) } });
  if (!res.ok) throw new Error(`Falha ao baixar a referencia (${res.status}).`);
  const buf = await res.arrayBuffer();
  const { normalizeUploadedImage } = await import("@/lib/image-normalize");
  const normalized = await normalizeUploadedImage(buf);
  if (normalized) return { blob: new Blob([new Uint8Array(normalized.bytes)], { type: normalized.contentType }), name: "reference.jpg" };
  const type = res.headers.get("content-type") || "image/jpeg";
  return { blob: new Blob([buf], { type }), name: "reference.png" };
}

// Tenta as referencias EM ORDEM e usa a primeira que baixar. Sem isso, uma unica
// foto num host bloqueado travava o produto para sempre, mesmo havendo outras.
async function fetchFirstReference(urls: string[], doFetch: typeof fetch): Promise<{ blob: Blob; name: string; url: string }> {
  const tried: string[] = [];
  const motivos: string[] = [];
  for (const url of urls) {
    if (!url) continue;
    tried.push(url);
    try {
      const ref = await fetchReference(url, doFetch);
      return { ...ref, url };
    } catch (e: unknown) {
      motivos.push(`${url.slice(0, 80)} -> ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  throw new ReferenceDownloadError(
    tried.length
      ? `Nenhuma das ${tried.length} foto(s) de referencia pode ser baixada. ${motivos.join(" | ")}`
      : "Produto sem foto de referencia.",
    tried
  );
}

// Primeira geração usa uma referência, com alternativas para download.
// Edições enviam a base e todas as referências obrigatórias, na ordem do prompt.
export async function generateOpenAiImage(opts: {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  quality?: string;
  complexity?: ImageComplexity;
  size?: string;
  prompt: string;
  // Nivel do filtro de conteudo. Default "low" (ver NOTA abaixo).
  moderation?: "low" | "auto";
  // Uma URL ou a lista em ordem de preferencia: usa a primeira que baixar.
  referenceUrl: string | string[];
  // Edição: entradas obrigatórias, na ordem base / referência escolhida / produto.
  editReferenceUrls?: string[];
  fetchImpl?: typeof fetch;
}): Promise<OpenAiImageResult> {
  const doFetch = opts.fetchImpl || fetch;
  const baseUrl = (opts.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = opts.model || ROLE_DEFAULTS.text.model;
  const quality = opts.quality || "medium";
  const size = opts.size || "1024x1024";
  const moderation = opts.moderation || "low";

  const refs = opts.editReferenceUrls?.length
    ? await Promise.all(opts.editReferenceUrls.map(async url => {
        try { return { ...await fetchReference(url, doFetch), url }; }
        catch (error) { throw new ReferenceDownloadError(`Referência obrigatória da edição indisponível: ${error instanceof Error ? error.message : String(error)}`, [url]); }
      }))
    : [await fetchFirstReference(Array.isArray(opts.referenceUrl) ? opts.referenceUrl : [opts.referenceUrl], doFetch)];
  const originalUrls = Array.isArray(opts.referenceUrl) ? opts.referenceUrl : [opts.referenceUrl];
  const ref = refs.find(r => originalUrls.includes(r.url)) || refs[0];

  // NOTA: gpt-image-1 e variantes (gpt-image-1-mini, gpt-image-1.5, chatgpt-image-latest)
  // SEMPRE retornam data[].b64_json e NAO aceitam o parametro `response_format`.
  // Esse parametro so existe para dall-e-2 / dall-e-3; passa-lo aqui retorna HTTP 400
  // ("Unknown parameter: response_format"). Fonte: developers.openai.com/api/reference
  // /resources/images/methods/generate (consultado 2026-06-26).
  const form = new FormData();
  form.append("model", model);
  form.append("prompt", opts.prompt);
  form.append("size", size);
  form.append("quality", quality);
  form.append("n", "1");
  if (/^gpt-image-2\.6-(sunburst|flare)$/.test(model) && opts.complexity) form.append("complexity", opts.complexity);
  // O armazenamento e os compositores recebem PNG; SVG/GIF sao fluxos distintos.
  if (/^(gpt-image|chatgpt-image)/i.test(model)) form.append("output_format", "png");
  // NOTA: `moderation` SO existe nos modelos gpt-image (gpt-image-1, -mini, 1.5,
  // chatgpt-image-latest); em dall-e-* retorna 400 "Unknown parameter", igual ao
  // response_format acima. O default da OpenAI e "auto", que barra catalogo de
  // MODA INTIMA com safety_violations=[sexual] mesmo em foto de produto legitima
  // (caso real 2026-07-21). "low" e o nivel menos restritivo que a propria API
  // oferece — e a Ad Policy da OpenAI permite lingerie/swimwear em contexto de
  // varejo. Nao libera nudez: o filtro continua ativo, so para de tratar peca
  // intima como conteudo sexual. Fonte: developers.openai.com/api/reference
  // /resources/images/methods/edit (consultado 2026-07-21).
  if (/^(gpt-image|chatgpt-image)/i.test(model)) form.append("moderation", moderation);
  for (const input of refs) form.append(opts.editReferenceUrls?.length ? "image[]" : "image", input.blob, input.name);

  const res = await doFetch(`${baseUrl}/images/edits`, {
    method: "POST",
    headers: { Authorization: `Bearer ${opts.apiKey}` },
    body: form,
  });

  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(json?.error?.message || `Erro OpenAI ${res.status}`);
    err.status = res.status;
    err.code = json?.error?.code || json?.error?.type || null;
    err.retryAfter = res.headers.get("retry-after"); // usado só no 429 (prioridade sobre o backoff)
    throw err;
  }
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new Error("Resposta da OpenAI sem b64_json.");
  const pngBytes = new Uint8Array(Buffer.from(b64, "base64"));
  const u = json?.usage || {};
  return {
    pngBytes,
    referenceUrl: ref.url,
    referenceUrls: refs.map(r => r.url),
    usage: {
      ...(Number.isFinite(u.input_tokens_details?.text_tokens) && Number.isFinite(u.input_tokens_details?.image_tokens)
        ? { inputText: u.input_tokens_details.text_tokens, inputImage: u.input_tokens_details.image_tokens } : {}),
      total: Number.isFinite(u.total_tokens) ? u.total_tokens : null,
      input: Number.isFinite(u.input_tokens) ? u.input_tokens : null,
      output: Number.isFinite(u.output_tokens) ? u.output_tokens : null,
    },
  };
}
