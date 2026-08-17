import { describe, it, expect } from "vitest";
import { buildReferenceStyleExtractionPrompt } from "@/lib/image-reference-style";

describe("buildReferenceStyleExtractionPrompt", () => {
  it("probe explicitamente a IA a ignorar marca/logo/texto da referencia", () => {
    const p = buildReferenceStyleExtractionPrompt();
    expect(p.toLowerCase()).toContain("marca");
    expect(p.toLowerCase()).toContain("logo");
    expect(p).toMatch(/nunca/i);
  });

  it("pede so composicao/estilo, nao cor especifica nem o produto", () => {
    const p = buildReferenceStyleExtractionPrompt();
    expect(p.toLowerCase()).toContain("composi");
    expect(p.toLowerCase()).toContain("layout");
  });
});
