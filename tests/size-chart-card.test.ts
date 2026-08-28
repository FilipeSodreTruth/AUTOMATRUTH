import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { renderSizeChartCard } from "@/lib/size-chart-card";

describe("renderSizeChartCard", () => {
  it("desenha um card 1200x1200 a partir da tabela digitada", async () => {
    const card = await renderSizeChartCard({
      title: "Baby Doll Infantil Girafa",
      chart: {
        columns: ["Largura", "Comprimento"],
        rows: [
          { size: "4", values: ["38", "58"] },
          { size: "6", values: ["40", "60"] },
          { size: "8", values: ["42", "62"] }
        ]
      },
      maxBytes: 2_000_000
    });

    expect(card.bytes.byteLength).toBeGreaterThan(1000);
    const meta = await sharp(Buffer.from(card.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
  }, 20000);
});
