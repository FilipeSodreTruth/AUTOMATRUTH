import { describe, it, expect } from "vitest";
import { clampTitleSeo } from "@/lib/ai-copy";

describe("clampTitleSeo", () => {
  it("mantem titulo dentro do limite sem alterar", () => {
    expect(clampTitleSeo("Torneira Gourmet Cozinha Flexível Preta")).toBe("Torneira Gourmet Cozinha Flexível Preta");
  });

  it("corta titulo acima do limite na ultima palavra inteira, nunca no meio de uma palavra", () => {
    // 61 caracteres - o caso real achado no MegaAr
    const title = "União Redutora Latão SAE 5/16 x 3/8 Refrigeração e Hidráulica";
    const result = clampTitleSeo(title);
    expect(result.length).toBeLessThanOrEqual(60);
    expect(title.startsWith(result)).toBe(true);
    // Nao pode ter cortado no meio de "Hidráulica"
    expect(result.endsWith("Hidráuli")).toBe(false);
  });

  it("tira pontuacao solta que sobra no final apos o corte", () => {
    // Construido pra que "Item," seja a ultima palavra INTEIRA que cabe no
    // limite - o corte por palavra preserva a virgula, que a limpeza final tira.
    const title = "A".repeat(50) + " Item, Outro Texto Aqui";
    const result = clampTitleSeo(title);
    expect(result.length).toBeLessThanOrEqual(60);
    expect(result.endsWith(",")).toBe(false);
  });

  it("respeita um maxLength customizado", () => {
    expect(clampTitleSeo("Palavra Curta", 5)).toBe("Palav");
  });

  it("tira conjuncao/preposicao pendurada no final apos o corte (caso real do MegaAr)", () => {
    const result = clampTitleSeo("União Redutora Latão SAE 5/16 x 3/8 Refrigeração e Hidráulica");
    expect(result).toBe("União Redutora Latão SAE 5/16 x 3/8 Refrigeração");
    expect(result.length).toBeLessThanOrEqual(60);
  });
});
