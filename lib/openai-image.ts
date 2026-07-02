export type OpenAiImageUsage = { total: number | null; input: number | null; output: number | null };
export type OpenAiImageResult = { pngBytes: Uint8Array; usage: OpenAiImageUsage };

const BROWSER_HEADERS: Record<string, string> = {
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
};

async function fetchReference(url: string, doFetch: typeof fetch): Promise<Blob> {
  let referer = "";
  try { referer = new URL(url).origin + "/"; } catch { /* url invalida */ }
  const res = await doFetch(url, { headers: { ...BROWSER_HEADERS, ...(referer ? { referer } : {}) } });
  if (!res.ok) throw new Error(`Falha ao baixar a referencia (${res.status}).`);
  const buf = await res.arrayBuffer();
  const type = res.headers.get("content-type") || "image/jpeg";
  return new Blob([buf], { type });
}

// Gera UMA imagem com a Images API. Envia SO 1 referencia (controle de custo).
export async function generateOpenAiImage(opts: {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  quality?: string;
  size?: string;
  prompt: string;
  referenceUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<OpenAiImageResult> {
  const doFetch = opts.fetchImpl || fetch;
  const baseUrl = (opts.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = opts.model || "gpt-image-1-mini";
  const quality = opts.quality || "medium";
  const size = opts.size || "1024x1024";

  const refBlob = await fetchReference(opts.referenceUrl, doFetch);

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
  form.append("image", refBlob, "reference.png"); // EXATAMENTE 1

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
    usage: {
      total: Number.isFinite(u.total_tokens) ? u.total_tokens : null,
      input: Number.isFinite(u.input_tokens) ? u.input_tokens : null,
      output: Number.isFinite(u.output_tokens) ? u.output_tokens : null,
    },
  };
}
