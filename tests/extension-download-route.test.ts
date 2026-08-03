import JSZip from "jszip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/extension/download/route";

async function backgroundFrom(response: Response) {
  const zip = await JSZip.loadAsync(await response.arrayBuffer());
  return zip.file("truth-capture-extension/background.js")!.async("text");
}

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/extension/download", () => {
  it("injeta somente a origem HTTPS normalizada configurada no pacote de producao", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "https://app.example/some/path");

    const response = await GET();
    const background = await backgroundFrom(response);

    expect(response.status).toBe(200);
    expect(background).toContain('const OPPORTUNITY_TRUSTED_ORIGIN = "https://app.example";');
    expect(background).not.toContain("__TRUTH_OPPORTUNITY_TRUSTED_ORIGIN__");
    expect(background).not.toContain("some/path");
    expect(background).not.toContain("unrelated.example");
  });

  it.each(["", "notaurl", "http://app.example", "https://app.example?token=x"])(
    "falha com configuracao de producao insegura %j sem vazar detalhe",
    async (baseUrl) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("APP_BASE_URL", baseUrl);

      const response = await GET();

      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({
        ok: false,
        error: "Falha ao configurar o pacote da extensao."
      });
    }
  );

  it("aceita em desenvolvimento somente APP_BASE_URL local explicita", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("APP_BASE_URL", "http://127.0.0.1:3001");

    const response = await GET();
    const background = await backgroundFrom(response);

    expect(response.status).toBe(200);
    expect(background).toContain('const OPPORTUNITY_TRUSTED_ORIGIN = "http://127.0.0.1:3001";');
  });
});
