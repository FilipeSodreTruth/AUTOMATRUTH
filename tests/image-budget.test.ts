import { describe, it, expect } from "vitest";
import sharp from "sharp";
import {
  IMAGE_MAX_BYTES,
  imageBudget,
  encodeWithinBudget,
  normalizeUploadedImage,
  imageFormatMeta,
} from "../lib/image-budget";

// PNG solido NxN (pequeno em bytes: cor chapada comprime muito).
async function solidPng(size: number): Promise<Buffer> {
  return sharp({ create: { width: size, height: size, channels: 3, background: { r: 10, g: 120, b: 60 } } })
    .png()
    .toBuffer();
}

describe("imageBudget", () => {
  it("mapeia os ERPs para os tetos exatos", () => {
    expect(IMAGE_MAX_BYTES).toEqual({ bling: 2_900_000, olist: 1_900_000 });
    expect(imageBudget("bling")).toBe(2_900_000);
    expect(imageBudget("olist")).toBe(1_900_000);
  });
  it("faz fallback para o teto do bling", () => {
    expect(imageBudget(null)).toBe(2_900_000);
    expect(imageBudget("xpto")).toBe(2_900_000);
  });
});

describe("encodeWithinBudget", () => {
  it("entrega JPEG mesmo quando o PNG cabe no teto", async () => {
    const png = await solidPng(1200);
    const out = await encodeWithinBudget(png, 2_900_000);
    expect(out.format).toBe("jpeg");
    expect((await sharp(out.bytes).metadata()).format).toBe("jpeg");
    expect(out.bytes.byteLength).toBeLessThanOrEqual(2_900_000);
  });
  it("recusa um teto impossível em vez de gravar um arquivo inválido", async () => {
    const png = await solidPng(1200);
    await expect(encodeWithinBudget(png, 100)).rejects.toThrow();
  });
});

describe("normalizeUploadedImage", () => {
  it("redimensiona para 1200x1200 e respeita o teto", async () => {
    const big = await solidPng(2000);
    const out = await normalizeUploadedImage(new Uint8Array(big), 1_900_000);
    const meta = await sharp(Buffer.from(out.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
    expect(out.bytes.byteLength).toBeLessThanOrEqual(1_900_000);
  });
});

describe("imageFormatMeta", () => {
  it("mapeia format -> ext/contentType", () => {
    expect(imageFormatMeta("png")).toEqual({ ext: "png", contentType: "image/png" });
    expect(imageFormatMeta("jpeg")).toEqual({ ext: "jpg", contentType: "image/jpeg" });
  });
});

it("limita a foto mesmo com ruído e mantém áreas transparentes brancas", async () => {
  const { randomBytes } = await import("node:crypto");
  const png = await sharp(randomBytes(1200 * 1200 * 3), { raw: { width:1200, height:1200, channels:3 } }).png().toBuffer();
  const photo = await normalizeUploadedImage(png, imageBudget("bling"));
  expect(photo.bytes.byteLength).toBeLessThan(1_000_000);
  expect((await sharp(photo.bytes).metadata()).format).toBe("jpeg");
  const alpha = await sharp({create:{width:50,height:50,channels:4,background:"#00000000"}}).png().toBuffer();
  const empty = await normalizeUploadedImage(alpha,imageBudget("olist"));
  expect((await sharp(empty.bytes).stats()).channels[0].min).toBeGreaterThan(248);
});
