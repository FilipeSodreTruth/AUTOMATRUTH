import { describe, expect, it } from "vitest";
import {
  buildProductCopyPrompt,
  manualDescriptionSources,
  variationPromptIncludesManualDescriptions
} from "@/lib/ai-copy";

describe("descrição própria de variação junto da fonte do pai", () => {
  it("combina no prompt a descrição manual do pai e a enviada para a variação", () => {
    const parent = {
      originalName: "Camiseta Básica",
      brand: "Marca",
      rawSpreadsheetData: JSON.stringify({ DescricaoCliente: "Malha macia de algodão." }),
      decisions: [],
      candidates: []
    } as never;
    const variation = {
      originalName: "Camiseta Básica Rosa Claro",
      brand: "Marca",
      rawSpreadsheetData: JSON.stringify({ DescricaoCliente: "Modelagem feminina com gola redonda." }),
      decisions: [],
      candidates: []
    } as never;

    const parentText = manualDescriptionSources(parent);
    const variationText = manualDescriptionSources(variation);
    const prompt = buildProductCopyPrompt(variation, undefined, undefined, [], parent);

    expect(prompt).toContain("Malha macia de algodão.");
    expect(prompt).toContain("Modelagem feminina com gola redonda.");
    expect(prompt).toContain("combine-a com o texto manual enviado especificamente para esta variacao");
    expect(variationPromptIncludesManualDescriptions(prompt, "Camiseta Básica", variationText)).toBe(true);
    expect(variationPromptIncludesManualDescriptions(prompt, "Outro pai", variationText)).toBe(false);
    expect(parentText).toEqual(["Malha macia de algodão."]);
  });

  it("reconhece descrição manual recebida pela curação", () => {
    const product = {
      rawSpreadsheetData: JSON.stringify({}),
      webhookLogs: [{
        type: "curation_resolved",
        payload: JSON.stringify({ descricao_do_link_origem: "manual", descricao_do_link: "Tecido com elastano." })
      }]
    } as never;

    expect(manualDescriptionSources(product)).toEqual(["Tecido com elastano."]);
  });
});
