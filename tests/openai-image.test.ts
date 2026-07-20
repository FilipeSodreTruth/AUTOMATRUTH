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
    expect(form.get("model")).toBe("gpt-image-1-mini");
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
