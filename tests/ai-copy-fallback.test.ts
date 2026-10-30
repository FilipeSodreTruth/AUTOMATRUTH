import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateCopyWithAi } from "@/lib/ai-copy";

const originalFetch = global.fetch;

beforeEach(() => {
  vi.stubEnv("AI_API_KEY", "test-key");
  vi.stubEnv("AI_MODEL_COPY", "test/primary");
  vi.stubEnv("AI_MODEL_COPY_FALLBACK", "deepseek/deepseek-v4.1-flash");
});

afterEach(() => {
  global.fetch = originalFetch;
  vi.unstubAllEnvs();
});

describe("generateCopyWithAi fallback", () => {
  it("usa DeepSeek com JSON mode quando o modelo principal nao retorna JSON", async () => {
    const fallbackRaw = {
      model: "deepseek/deepseek-v4.1-flash",
      provider: "test-provider",
      choices: [{ message: { content: JSON.stringify({
        titulo_seo: "Fenix Plus Produto de Limpeza Concentrado 5 Litros",
        descricao_html: "<p>Produto de limpeza concentrado em galão de 5 litros.</p>"
      }) } }]
    };
    global.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "" } }] }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => fallbackRaw }) as any;

    const result = await generateCopyWithAi("Gere título e descrição conforme o modelo pedido.", [], { minTitle: 0 });
    const calls = (global.fetch as any).mock.calls;
    const primaryRequest = JSON.parse(String(calls[0][1].body));
    const fallbackRequest = JSON.parse(String(calls[1][1].body));

    expect(calls).toHaveLength(2);
    expect(primaryRequest.model).toBe("test/primary");
    expect(fallbackRequest.model).toBe("deepseek/deepseek-v4.1-flash");
    expect(fallbackRequest.response_format).toEqual({ type: "json_object" });
    expect(result.titleSeo).toBe("Fenix Plus Produto de Limpeza Concentrado 5 Litros");
    expect(result.descriptionHtml).toContain("Produto de limpeza concentrado");
    expect(JSON.parse(String(result.rawResponse)).provider).toBe("test-provider");
  });
});
