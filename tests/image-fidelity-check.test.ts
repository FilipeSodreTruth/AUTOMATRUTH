import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { checkImageFidelity } from "@/lib/image-fidelity-check";

describe("checkImageFidelity", () => {
  const originalEnv = process.env.AI_API_KEY;
  beforeEach(() => {
    process.env.AI_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    process.env.AI_API_KEY = originalEnv;
    vi.unstubAllGlobals();
  });

  function mockAiResponse(content: string) {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] })
    } as Response);
  }

  it("sinaliza quando a IA reprova com motivo", async () => {
    mockAiResponse('{"ok": false, "motivo": "Pinos do plugue em fileira reta, referencia mostra arranjo triangular"}');
    const result = await checkImageFidelity({ referenceUrl: "https://x/ref.png", generatedUrl: "https://x/gen.png" });
    expect(result).toEqual({ ok: false, motivo: "Pinos do plugue em fileira reta, referencia mostra arranjo triangular" });
  });

  it("nao sinaliza quando a IA aprova", async () => {
    mockAiResponse('{"ok": true}');
    const result = await checkImageFidelity({ referenceUrl: "https://x/ref.png", generatedUrl: "https://x/gen.png" });
    expect(result).toEqual({ ok: true });
  });

  it("degrada pra ok:true em resposta sem JSON valido (nao bloqueia por indisponibilidade)", async () => {
    mockAiResponse("desculpe, nao consigo comparar");
    const result = await checkImageFidelity({ referenceUrl: "https://x/ref.png", generatedUrl: "https://x/gen.png" });
    expect(result).toEqual({ ok: true });
  });

  it("degrada pra ok:true sem AI_API_KEY, sem chamar fetch", async () => {
    delete process.env.AI_API_KEY;
    const result = await checkImageFidelity({ referenceUrl: "https://x/ref.png", generatedUrl: "https://x/gen.png" });
    expect(result).toEqual({ ok: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("degrada pra ok:true quando o fetch falha", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("timeout"));
    const result = await checkImageFidelity({ referenceUrl: "https://x/ref.png", generatedUrl: "https://x/gen.png" });
    expect(result).toEqual({ ok: true });
  });
});
