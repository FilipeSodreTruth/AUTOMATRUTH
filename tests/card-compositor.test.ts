import { describe, it, expect, beforeAll } from "vitest";
import sharp from "sharp";
import { renderInfoCard } from "../lib/card-compositor";

let scene: Uint8Array;
beforeAll(async () => {
  // cena de teste: quadrado sólido 1024x1024
  scene = new Uint8Array(await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#334155" } }).png().toBuffer());
});

const ad = {
  cor_destaque: { hex: "#0ea5e9" },
  beneficios: ["Benefício A", "Benefício B"],
  img2_specs: { headline: "Corta melhor", itens: [{ titulo: "Lâmina em aço", descricao: "durável", icone: "scissors" }], beneficios_rodape: ["Resistente"] },
  img3_avaliacoes: { headline: "Quem comprou recomenda", cards: [{ iniciais: "M.S.", texto: "Excelente" }] },
};

describe("renderInfoCard", () => {
  it("card 2 -> imagem 1200x1200 <=2,9MB", async () => {
    const out = await renderInfoCard({ scene, artDirection: ad, slot: "2-especificacoes", maxBytes: 2_900_000 });
    expect(out).not.toBeNull();
    expect(out!.width).toBe(1200);
    expect(out!.height).toBe(1200);
    expect(out!.bytes.byteLength).toBeLessThanOrEqual(2_900_000);
    const meta = await sharp(Buffer.from(out!.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
    expect(["png", "jpeg"]).toContain(out!.format);
  }, 30000);

  it("card 3 sem avaliações -> null", async () => {
    const out = await renderInfoCard({ scene, artDirection: { ...ad, img3_avaliacoes: { cards: [] } }, slot: "3-avaliacoes", maxBytes: 2_900_000 });
    expect(out).toBeNull();
  });
});
