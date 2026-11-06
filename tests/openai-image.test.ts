import { describe, it, expect, vi } from "vitest";
import { generateOpenAiImage, ReferenceDownloadError } from "@/lib/openai-image";

const PNG_B64 = Buffer.from("fake-png-bytes").toString("base64");

function makeFetch() {
  // 1a chamada = baixar referencia; 2a = images/edits
  return vi.fn(async (url: string, _init?: RequestInit) => {
    if (String(url).includes("/images/edits")) {
      return new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }], usage: { total_tokens: 500, input_tokens: 300, output_tokens: 200 } }), { status: 200 });
    }
    return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/jpeg" } });
  });
}

describe("generateOpenAiImage", () => {
  it("envia EXATAMENTE 1 referencia e devolve bytes + usage", async () => {
    const fetchImpl = makeFetch();
    const res = await generateOpenAiImage({
      apiKey: "sk-test", prompt: "card", referenceUrl: "https://x/ref.jpg",
      model: "gpt-image-1-mini", quality: "medium", fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(Buffer.from(res.pngBytes).toString()).toBe("fake-png-bytes");
    // Finding 2: assert all usage fields
    expect(res.usage.total).toBe(500);
    expect(res.usage.input).toBe(300);
    expect(res.usage.output).toBe(200);

    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    expect(form.getAll("image")).toHaveLength(1);
    expect(form.get("model")).toBe("gpt-image-1-mini");
    expect(form.get("quality")).toBe("medium");

    // Finding 3: confirm the reference-download leg also used the injected fetch
    const refCall = fetchImpl.mock.calls.find((c) => !String(c[0]).includes("/images/edits"));
    expect(refCall).toBeDefined();
    expect(String(refCall![0])).toBe("https://x/ref.jpg");
  });

  it("usa defaults (model/quality/size) quando omitidos", async () => {
    const fetchImpl = makeFetch();
    await generateOpenAiImage({
      apiKey: "sk-test", prompt: "card", referenceUrl: "https://x/ref.jpg",
      // model, quality, size deliberadamente omitidos
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    expect(form.get("model")).toBe("gpt-image-2.6-sunburst");
    expect(form.get("quality")).toBe("medium");
    expect(form.get("size")).toBe("1024x1024");
  });

  it("pula a referencia bloqueada (444) e usa a proxima que baixar", async () => {
    const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/images/edits")) {
        return new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }], usage: {} }), { status: 200 });
      }
      // A 1a foto esta num host com WAF; a 2a baixa normal.
      if (u.includes("bloqueada")) return new Response(null, { status: 444 });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/jpeg" } });
    });
    const res = await generateOpenAiImage({
      apiKey: "sk", prompt: "p",
      referenceUrl: ["https://x/bloqueada.jpg", "https://x/ok.jpg"],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    // Registra a foto REALMENTE usada, nao a primeira da lista.
    expect(res.referenceUrl).toBe("https://x/ok.jpg");
    expect(fetchImpl.mock.calls.filter((c) => !String(c[0]).includes("/images/edits"))).toHaveLength(2);
  });

  it("todas as referencias bloqueadas -> ReferenceDownloadError, sem chamar a API paga", async () => {
    const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
      if (String(url).includes("/images/edits")) throw new Error("nao deveria chamar a API paga");
      return new Response(null, { status: 444 });
    });
    await expect(generateOpenAiImage({
      apiKey: "sk", prompt: "p",
      referenceUrl: ["https://x/a.jpg", "https://x/b.jpg"],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    })).rejects.toBeInstanceOf(ReferenceDownloadError);
    expect(fetchImpl.mock.calls.some((c) => String(c[0]).includes("/images/edits"))).toBe(false);
  });

  // Moderacao: o default `auto` da OpenAI barra catalogo de moda intima com
  // safety_violations=[sexual]. `low` e o nivel que a propria OpenAI oferece
  // para uso comercial (a Ad Policy permite lingerie em contexto de varejo).
  it("envia moderation=low por padrao nos modelos gpt-image", async () => {
    const fetchImpl = makeFetch();
    await generateOpenAiImage({
      apiKey: "sk", prompt: "p", referenceUrl: "https://x/r.jpg",
      model: "gpt-image-1.5", fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    expect(form.get("moderation")).toBe("low");
  });

  it("respeita moderation explicito", async () => {
    const fetchImpl = makeFetch();
    await generateOpenAiImage({
      apiKey: "sk", prompt: "p", referenceUrl: "https://x/r.jpg",
      model: "gpt-image-1.5", moderation: "auto", fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    expect(form.get("moderation")).toBe("auto");
  });

  // `moderation` so existe nos modelos gpt-image; mandar para dall-e devolve 400
  // "Unknown parameter" (mesma armadilha do response_format).
  it("NAO envia moderation em modelo dall-e", async () => {
    const fetchImpl = makeFetch();
    await generateOpenAiImage({
      apiKey: "sk", prompt: "p", referenceUrl: "https://x/r.jpg",
      model: "dall-e-2", fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    expect(form.get("moderation")).toBeNull();
  });

  it("propaga erro de politica (status 400) com .status", async () => {
    const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
      if (String(url).includes("/images/edits")) {
        return new Response(JSON.stringify({ error: { message: "blocked by safety system", code: "moderation_blocked" } }), { status: 400 });
      }
      return new Response(new Uint8Array([1]), { status: 200, headers: { "content-type": "image/png" } });
    });
    await expect(generateOpenAiImage({
      apiKey: "sk", prompt: "p", referenceUrl: "https://x/r.png", fetchImpl: fetchImpl as unknown as typeof fetch,
    })).rejects.toMatchObject({ status: 400, code: "moderation_blocked" });
  });
});

describe("normalizacao da referencia (fotos de celular)", () => {
  it("re-encoda referencia real para JPEG canonico <=2048px, nome reference.jpg", async () => {
    const sharp = (await import("sharp")).default;
    // simula foto de celular: PNG grande (3000x2400)
    const fotoCelular = await sharp({ create: { width: 3000, height: 2400, channels: 3, background: { r: 200, g: 100, b: 50 } } })
      .png()
      .toBuffer();
    const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
      if (String(url).includes("/images/edits")) {
        return new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }], usage: {} }), { status: 200 });
      }
      return new Response(fotoCelular, { status: 200, headers: { "content-type": "image/png" } });
    });
    await generateOpenAiImage({
      apiKey: "sk", prompt: "p", referenceUrl: "https://x/celular.png",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    const file = form.get("image") as File;
    expect(file.name).toBe("reference.jpg");
    expect(file.type).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(await file.arrayBuffer())).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(2048);
    expect(meta.exif).toBeUndefined();
  });

  it("bytes que o sharp nao abre seguem crus (comportamento antigo preservado)", async () => {
    const fetchImpl = makeFetch(); // referencia fake [1,2,3]
    await generateOpenAiImage({
      apiKey: "sk", prompt: "p", referenceUrl: "https://x/ref.jpg",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    const file = form.get("image") as File;
    expect(await file.arrayBuffer()).toEqual(new Uint8Array([1, 2, 3]).buffer);
  });
});

describe('referências de edição', () => {
  it('envia base, outra imagem escolhida e produto como entradas distintas na ordem declarada', async () => {
    const fetchImpl = makeFetch();
    const result = await generateOpenAiImage({ apiKey: 'sk', prompt: 'Ajustar costas', referenceUrl: 'https://x/produto.jpg',
      editReferenceUrls: ['https://x/base.png', 'https://x/avaliacoes.png', 'https://x/produto.jpg'], fetchImpl: fetchImpl as typeof fetch });
    const form = fetchImpl.mock.calls.find(c => String(c[0]).includes('/images/edits'))![1]!.body as FormData;
    expect(form.getAll('image[]')).toHaveLength(3);
    expect(result.referenceUrls).toEqual(['https://x/base.png', 'https://x/avaliacoes.png', 'https://x/produto.jpg']);
    expect(result.referenceUrl).toBe('https://x/produto.jpg');
  });
  it('falha no download da base não vira geração com outra foto e não cobra chamada', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('base')) return new Response(null, { status: 404 });
      if (url.includes('/images/edits')) throw new Error('Chamada paga indevida');
      return new Response(new Uint8Array([1,2,3]));
    });
    await expect(generateOpenAiImage({ apiKey: 'sk', prompt: 'p', referenceUrl: 'https://x/produto.jpg',
      editReferenceUrls: ['https://x/base.png', 'https://x/produto.jpg'], fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(ReferenceDownloadError);
    expect(fetchImpl.mock.calls.some(c => c[0].includes('/images/edits'))).toBe(false);
  });
});


describe("GPT Image 2.6", () => {
  it.each(["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"])("envia complexity independente de quality e fixa PNG para %s", async model => {
    const fetchImpl = makeFetch();
    await generateOpenAiImage({ apiKey: "test", prompt: "foto", referenceUrl: "https://x/ref.jpg", model, quality: "medium", complexity: "high", fetchImpl: fetchImpl as unknown as typeof fetch });
    const form = fetchImpl.mock.calls.find(c => String(c[0]).includes("/images/edits"))![1]!.body as FormData;
    expect(form.get("complexity")).toBe("high");
    expect(form.get("quality")).toBe("medium");
    expect(form.get("output_format")).toBe("png");
    expect(form.has("input_fidelity")).toBe(false);
  });
  it("nao envia complexity a modelo legado", async () => {
    const fetchImpl = makeFetch();
    await generateOpenAiImage({ apiKey: "test", prompt: "foto", referenceUrl: "https://x/ref.jpg", model: "gpt-image-1.5", complexity: "low", fetchImpl: fetchImpl as unknown as typeof fetch });
    const form = fetchImpl.mock.calls.find(c => String(c[0]).includes("/images/edits"))![1]!.body as FormData;
    expect(form.has("complexity")).toBe(false);
  });
});


it("preserva detalhes de input para contabilizar o GPT Image 2.6", async () => {
  const fetchImpl = vi.fn(async (url: string) => String(url).includes("/images/edits")
    ? new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }], usage: { total_tokens: 1300, input_tokens: 300, output_tokens: 1000, input_tokens_details: { text_tokens: 100, image_tokens: 200 } } }))
    : new Response(new Uint8Array([1, 2, 3])));
  const result = await generateOpenAiImage({ apiKey: "test", prompt: "foto", referenceUrl: "https://x/ref.jpg", fetchImpl: fetchImpl as unknown as typeof fetch });
  expect(result.usage).toEqual({ total: 1300, input: 300, output: 1000, inputText: 100, inputImage: 200 });
});
