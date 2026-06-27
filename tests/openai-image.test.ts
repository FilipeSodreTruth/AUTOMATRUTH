import { describe, it, expect, vi } from "vitest";
import { generateOpenAiImage } from "@/lib/openai-image";

const PNG_B64 = Buffer.from("fake-png-bytes").toString("base64");

function makeFetch() {
  // 1a chamada = baixar referencia; 2a = images/edits
  return vi.fn(async (url: string) => {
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
    expect(res.usage.total).toBe(500);

    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    expect(form.getAll("image")).toHaveLength(1);
    expect(form.get("model")).toBe("gpt-image-1-mini");
    expect(form.get("quality")).toBe("medium");
  });

  it("propaga erro de politica (status 400) com .status", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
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
