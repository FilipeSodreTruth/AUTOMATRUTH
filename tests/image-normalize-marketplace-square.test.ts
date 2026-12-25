import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MARKETPLACE_SQUARE, normalizeMarketplaceSquare } from "@/lib/image-normalize";

// Foto de anuncio do ML vem em qualquer proporcao. O botao "Usar no cadastro"
// passa a enquadrar em 1200x1200 com fundo branco - mesma dimensao das 4 artes
// da IA (decisao do dono, 2026-09-01).
const png = (w: number, h: number, cor = "#ff0000") =>
  sharp({ create: { width: w, height: h, channels: 3, background: cor } }).png().toBuffer();

// Caixa que o conteudo vermelho ocupa dentro do quadro - prova que a foto pequena
// foi CENTRALIZADA, nao esticada.
async function caixaDoConteudo(bytes: Uint8Array) {
  const { data, info } = await sharp(Buffer.from(bytes)).raw().toBuffer({ resolveWithObject: true });
  let minX = Infinity, maxX = -1, minY = Infinity, maxY = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * info.channels;
      if (data[i] > 200 && data[i + 1] < 80) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { largura: maxX - minX + 1, altura: maxY - minY + 1 };
}

describe("normalizeMarketplaceSquare", () => {
  it.each([[600, 400], [1500, 900], [800, 1200], [3000, 3000]])(
    "%ix%i sai sempre em 1200x1200",
    async (w, h) => {
      const out = await normalizeMarketplaceSquare(await png(w, h));
      const meta = await sharp(Buffer.from(out!.bytes)).metadata();
      expect(meta.width).toBe(MARKETPLACE_SQUARE);
      expect(meta.height).toBe(MARKETPLACE_SQUARE);
      expect(out!.contentType).toBe("image/jpeg");
    }
  );

  it("foto menor que 1200 e centralizada, nunca esticada", async () => {
    const out = await normalizeMarketplaceSquare(await png(600, 400));
    expect(await caixaDoConteudo(out!.bytes)).toEqual({ largura: 600, altura: 400 });
  });

  it("foto maior cabe inteira, sem cortar e sem deformar", async () => {
    const out = await normalizeMarketplaceSquare(await png(1500, 900));
    // 1500x900 reduzido pra caber em 1200 de largura mantem a proporcao 5:3.
    expect(await caixaDoConteudo(out!.bytes)).toEqual({ largura: 1200, altura: 720 });
  });

  it("a sobra e BRANCA, nao preta", async () => {
    const out = await normalizeMarketplaceSquare(await png(1200, 600));
    const { data } = await sharp(Buffer.from(out!.bytes)).raw().toBuffer({ resolveWithObject: true });
    // Canto superior esquerdo cai na faixa de preenchimento.
    expect(data[0]).toBeGreaterThan(245);
    expect(data[1]).toBeGreaterThan(245);
    expect(data[2]).toBeGreaterThan(245);
  });

  it("PNG com transparencia nao vira fundo preto", async () => {
    const transparente = await sharp({
      create: { width: 800, height: 800, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } }
    }).png().toBuffer();
    const out = await normalizeMarketplaceSquare(transparente);
    const { data } = await sharp(Buffer.from(out!.bytes)).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(245);
  });

  it("bytes que o sharp nao abre devolvem null (chamador cai no caminho antigo)", async () => {
    expect(await normalizeMarketplaceSquare(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("webp vira JPEG - Shopee rejeita webp na exportacao", async () => {
    const webp = await sharp({ create: { width: 500, height: 500, channels: 3, background: { r: 10, g: 120, b: 200 } } })
      .webp()
      .toBuffer();
    const out = await normalizeMarketplaceSquare(webp);
    expect(out!.contentType).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(out!.bytes)).metadata();
    expect(meta.format).toBe("jpeg");
  });
});
