import { describe, expect, it } from "vitest";
import { termoDeBusca } from "@/lib/opportunities/scan-termo";

describe("termoDeBusca", () => {
  it("tira a grade de fornecedor, que envenena a busca", () => {
    // Medido em 2026-08-21: com "10-12-14" o ML devolveu 43 de 48 anuncios
    // INFANTIS para um vestido ADULTO; sem, foram 0 de 47.
    expect(termoDeBusca("VESTIDO ALÇA VISCOLYCRA COM BABADO 10-12-14")).toBe("vestido alca viscolycra com babado");
    expect(termoDeBusca("BABY LOOK VISCOLYCRA 10-12-14")).toBe("baby look viscolycra");
    expect(termoDeBusca("Blusa P/M/G Feminina")).toBe("blusa feminina");
    expect(termoDeBusca("Calça 36/38/40")).toBe("calca");
  });

  it("preserva número que faz parte do nome", () => {
    // Tirar numero solto quebraria "Kit 3", "UV 50+" e codigo de modelo.
    expect(termoDeBusca("Kit 3 Camiseta UV 50+")).toBe("kit 3 camiseta uv 50+");
    expect(termoDeBusca("Mouse M170 Logitech")).toBe("mouse m170 logitech");
  });

  it("nome que é só grade não vira busca vazia", () => {
    expect(termoDeBusca("10-12-14")).toBe("10-12-14");
  });
});
