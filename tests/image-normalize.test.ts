import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { normalizeUploadedImage, normalizeExtraPhoto, MAX_UPLOAD_DIM } from "@/lib/image-normalize";

describe("normalizeUploadedImage", () => {
  it("re-encoda imagem real para JPEG sRGB <=2048px sem EXIF", async () => {
    const fotoGrande = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 10, g: 120, b: 200 } } })
      .png()
      .toBuffer();
    const out = await normalizeUploadedImage(fotoGrande);
    expect(out).not.toBeNull();
    expect(out!.contentType).toBe("image/jpeg");
    expect(out!.ext).toBe("jpg");
    const meta = await sharp(Buffer.from(out!.bytes)).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(MAX_UPLOAD_DIM);
    expect(meta.exif).toBeUndefined();
  });

  it("imagem pequena nao e ampliada", async () => {
    const pequena = await sharp({ create: { width: 300, height: 200, channels: 3, background: { r: 0, g: 0, b: 0 } } }).jpeg().toBuffer();
    const out = await normalizeUploadedImage(pequena);
    const meta = await sharp(Buffer.from(out!.bytes)).metadata();
    expect(meta.width).toBe(300);
    expect(meta.height).toBe(200);
  });

  it("bytes ilegiveis retornam null (chamador mantem o original)", async () => {
    expect(await normalizeUploadedImage(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});

// Fotos extras (slot extra-*): Shopee rejeita webp na exportacao - sempre PNG,
// nunca o formato original (webp de link externo, jpg de upload etc).
describe("normalizeExtraPhoto", () => {
  it("webp vira PNG", async () => {
    const webp = await sharp({ create: { width: 500, height: 500, channels: 3, background: { r: 10, g: 120, b: 200 } } })
      .webp()
      .toBuffer();
    const out = await normalizeExtraPhoto(webp);
    expect(out).not.toBeNull();
    expect(out!.contentType).toBe("image/png");
    expect(out!.ext).toBe("png");
    const meta = await sharp(Buffer.from(out!.bytes)).metadata();
    expect(meta.format).toBe("png");
  });

  it("imagem grande e reduzida ao teto, sem ampliar a pequena", async () => {
    const grande = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer();
    const out = await normalizeExtraPhoto(grande);
    const meta = await sharp(Buffer.from(out!.bytes)).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(MAX_UPLOAD_DIM);
  });

  it("bytes ilegiveis retornam null", async () => {
    expect(await normalizeExtraPhoto(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});
