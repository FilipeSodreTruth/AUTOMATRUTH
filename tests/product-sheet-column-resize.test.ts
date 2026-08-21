import { describe, it, expect } from "vitest";
import { EDITABLE, DEFAULT_WIDTHS, MIN_COL_WIDTH } from "@/components/ProductSheetEditor";

// Resize arrasta a partir de startWidth + deltaX, com piso MIN_COL_WIDTH (ver ProductSheetEditor.startColumnResize).
function nextWidth(startWidth: number, deltaX: number) {
  return Math.max(MIN_COL_WIDTH, startWidth + deltaX);
}

describe("planilha: larguras de coluna redimensionaveis", () => {
  it("tem largura default para titulo + todas as 12 colunas editaveis", () => {
    expect(DEFAULT_WIDTHS.title).toBeGreaterThan(0);
    for (const c of EDITABLE) expect(DEFAULT_WIDTHS[c.key]).toBeGreaterThan(0);
  });

  it("arrasto aumenta/diminui a largura pelo delta", () => {
    expect(nextWidth(128, 40)).toBe(168);
    expect(nextWidth(128, -20)).toBe(108);
  });

  it("nao deixa a coluna ficar menor que o piso minimo", () => {
    expect(nextWidth(80, -500)).toBe(MIN_COL_WIDTH);
  });
});
