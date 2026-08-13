import { describe, expect, it } from "vitest";
import { normalizeBarcodeLines } from "@/lib/barcode-pool";

describe("normalizeBarcodeLines", () => {
  it("aceita linhas so com digitos, 8 a 14 caracteres", () => {
    const result = normalizeBarcodeLines("78912345\n7891234567890");
    expect(result.valid).toEqual(["78912345", "7891234567890"]);
    expect(result.invalid).toEqual([]);
  });

  it("remove espacos e hifens antes de validar", () => {
    const result = normalizeBarcodeLines("789-1234-567890\n 7891 2345 6789 ");
    expect(result.valid).toEqual(["7891234567890", "789123456789"]);
    expect(result.invalid).toEqual([]);
  });

  it("rejeita linha com letra ou tamanho fora do range 8-14, mantendo o texto original em invalid", () => {
    const result = normalizeBarcodeLines("ABC12345\n123\n123456789012345");
    expect(result.invalid).toEqual(["ABC12345", "123", "123456789012345"]);
    expect(result.valid).toEqual([]);
  });

  it("rejeita tamanho que nao e um GTIN valido (so aceita 8, 12, 13 ou 14 digitos)", () => {
    const result = normalizeBarcodeLines("123456789\n12345678901");
    expect(result.invalid).toEqual(["123456789", "12345678901"]);
    expect(result.valid).toEqual([]);
  });

  it("ignora linhas vazias e deduplica dentro da mesma importacao", () => {
    const result = normalizeBarcodeLines("7891234567890\n\n7891234567890\n   \n");
    expect(result.valid).toEqual(["7891234567890"]);
    expect(result.invalid).toEqual([]);
  });
});
