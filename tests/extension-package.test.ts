import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const dir = resolve(process.cwd(), "tools/ml-pricing-extension");
const manifest = JSON.parse(readFileSync(resolve(dir, "manifest.json"), "utf8"));
const rotaDoPacote = readFileSync(
  resolve(process.cwd(), "app/api/extension/download/route.ts"),
  "utf8"
);

// Todo .js que o manifest referencia (service worker + content scripts).
const arquivosDoManifest = [
  manifest.background?.service_worker,
  ...(manifest.content_scripts ?? []).flatMap((entry: { js?: string[] }) => entry.js ?? [])
].filter(Boolean) as string[];

describe("pacote da extensao", () => {
  it("empacota TODO arquivo que o manifest referencia", () => {
    // Faltar um arquivo nao quebra so a feature dele: background.js carrega
    // scan.js por importScripts, e o service worker morre na hora se o arquivo
    // nao existir - levando junto o fluxo de oportunidades. Aconteceu de verdade
    // em 2026-08-20: a varredura foi empacotada sem os scan*.js e TODA captura
    // falhou, sem erro visivel na pagina.
    for (const arquivo of arquivosDoManifest) {
      expect(rotaDoPacote, `${arquivo} nao esta em FILES na rota de download`).toContain(`"${arquivo}"`);
    }
  });

  it("os arquivos referenciados existem no repo", () => {
    for (const arquivo of arquivosDoManifest) {
      expect(() => readFileSync(resolve(dir, arquivo), "utf8"), `${arquivo} ausente`).not.toThrow();
    }
  });

  it("scan.js e carregado pelo background (senao o listener nunca registra)", () => {
    const background = readFileSync(resolve(dir, "background.js"), "utf8");
    expect(background).toContain('importScripts("scan.js")');
  });
});
