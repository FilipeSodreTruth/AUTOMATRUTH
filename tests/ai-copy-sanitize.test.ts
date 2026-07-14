import { describe, it, expect } from "vitest";
import { sanitizeSheetForPrompt } from "@/lib/ai-copy";

describe("sanitizeSheetForPrompt", () => {
  it("remove chaves de codigo/SKU do dump enviado a IA", () => {
    const out = sanitizeSheetForPrompt({
      Nome: "Furadeira XPTO",
      Codigo: "SKU-ABC-123",
      SKU: "SKU-ABC-123",
      "Código SKU": "SKU-ABC-123",
      RowId: "row_5_SKU-ABC-123",
      CodigoPai: "PAI-9",
      ParentSku: "PAI-9",
      Referencia: "REF-77",
    });
    expect(out).toEqual({ Nome: "Furadeira XPTO" });
    // Garantia dura: nenhum valor de codigo sobrou
    expect(JSON.stringify(out)).not.toContain("SKU-ABC-123");
    expect(JSON.stringify(out)).not.toContain("PAI-9");
    expect(JSON.stringify(out)).not.toContain("REF-77");
  });

  it("mantem a remocao de link, custo e URLs (regressao)", () => {
    const out = sanitizeSheetForPrompt({
      Nome: "Produto",
      LinkAnuncio: "https://x/y",
      Custo: "10,00",
      Foto: "https://cdn/img.png",
      Marca: "ACME",
    });
    expect(out).toEqual({ Nome: "Produto", Marca: "ACME" });
  });

  it("preserva campos legitimos (nao remove alem do necessario)", () => {
    const out = sanitizeSheetForPrompt({ Nome: "X", Cor: "Azul", Voltagem: "220V" });
    expect(out).toEqual({ Nome: "X", Cor: "Azul", Voltagem: "220V" });
  });
});
