import { describe, expect, it } from "vitest";
import { buildBlingProductPayload } from "@/lib/bling-api-export";
import { buildBlingRow, BLING_COLUMNS } from "@/lib/bling-export";
import { buildOlistProductPayload } from "@/lib/olist-api-export";
import { variationPromptIncludesManualDescriptions } from "@/lib/ai-copy";
import { htmlToPlainText, plainTextToHtml } from "@/components/products/text-html";

const html = "<p>Descrição &amp; conteúdo &lt; 10 cm<br><br><br>- Manter marcador<br>Modo de uso: preservar</p>";
function product(overrides: Record<string, unknown> = {}): any {
  return { id: "p1", originalName: "Produto", sku: "P1", relationType: "simple", rawSpreadsheetData: "{}", ownImages: "[]", decisions: [], candidates: [], images: [],
    aiGenerations: [{ titleSeo: "Produto", descriptionHtml: html, promptUsed: "DESCRICAO_FINAL_MANUAL\nPrompt de título" }], ...overrides };
}

describe("exportação da descrição final manual", () => {
  it("Bling API preserva entidades, quebras e marcadores", () => {
    expect(buildBlingProductPayload(product()).descricaoComplementar).toBe(html);
  });
  it("Bling CSV preserva o conteúdo", () => {
    expect(buildBlingRow(product())[BLING_COLUMNS.indexOf("Descrição Complementar")]).toBe(html);
  });
  it("Olist preserva o conteúdo", () => {
    expect(buildOlistProductPayload(product()).payload.descricaoComplementar).toBe(html);
  });
  it.each([{ shareParentDescription: true }, { cloneParentData: true }])("descrição final da variação prevalece sobre herança: %o", (flags) => {
    const parent = product({ relationType: "parent", ...flags });
    const child = product({ relationType: "variation", sku: "V1" });
    expect(buildBlingProductPayload(parent, [child]).variacoes?.[0].descricaoComplementar).toBe(html);
    expect(buildBlingRow(child, "", "Produto", Boolean(flags.cloneParentData), undefined, { share: Boolean(flags.shareParentDescription), description: "<p>Pai</p>" })[BLING_COLUMNS.indexOf("Descrição Complementar")]).toBe(html);
  });
  it("uma descrição final não exige regenerar texto combinado da variação", () => {
    expect(variationPromptIncludesManualDescriptions("DESCRICAO_FINAL_MANUAL\nPrompt de título", "Pai", ["Referência antiga"])).toBe(true);
  });
  it("conversão do editor preserva o texto literal ao aprovar", () => {
    const text = htmlToPlainText("<p> Texto &amp; &lt; &gt; &amp;lt;<br><br><br>Final </p>");
    expect(text).toBe(" Texto & < > &lt;\n\n\nFinal ");
    expect(plainTextToHtml(text)).toBe("<p> Texto &amp; &lt; &gt; &amp;lt;<br><br><br>Final </p>");
  });
});
