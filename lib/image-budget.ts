// Teto de peso das imagens por ERP + finalizacao (encode/normalize). Modulo LEVE:
// depende so de sharp (nao arrasta satori/resvg/fontes como o card-compositor),
// para poder ser usado tanto no worker de cards quanto na rota de upload do robo.
import sharp from "sharp";
import { normalizeErp, type Erp } from "@/lib/erp";

const SIZE = 1200;

// Bling aceita ate 3 MB; Olist ate 2 MB. Usamos margem sob cada limite.
export const IMAGE_MAX_BYTES: Record<Erp, number> = {
  bling: 2_900_000,
  olist: 1_900_000,
};

export function imageBudget(erp: string | null | undefined): number {
  return IMAGE_MAX_BYTES[normalizeErp(erp)];
}

export type EncodedImage = { bytes: Uint8Array; format: "png" | "jpeg" };

export function imageFormatMeta(format: "png" | "jpeg"): { ext: "png" | "jpg"; contentType: string } {
  return format === "jpeg"
    ? { ext: "jpg", contentType: "image/jpeg" }
    : { ext: "png", contentType: "image/png" };
}

// O fluxo Bling → Shopee é mais restritivo que o ERP. Mantemos texto e
// detalhes coloridos em 4:4:4 antes de recorrer a uma compressão maior.
const MAX_LISTING_BYTES = 990_000;

export async function encodeListingJpeg(source: ReturnType<typeof sharp>, maxBytes = MAX_LISTING_BYTES): Promise<Buffer> {
  const limit = Math.min(maxBytes, MAX_LISTING_BYTES);
  const opaque = source.flatten({ background: "#ffffff" });
  for (const quality of [92, 86, 80, 72, 65, 55, 44, 35]) {
    const bytes = await opaque.clone().jpeg({
      quality, chromaSubsampling: quality >= 80 ? "4:4:4" : "4:2:0"
    }).toBuffer();
    if (bytes.length <= limit) return bytes;
  }
  throw new Error("A imagem excede o limite mesmo após a compressão.");
}

export async function encodeWithinBudget(input: Buffer, maxBytes: number): Promise<EncodedImage> {
  return { bytes: await encodeListingJpeg(sharp(input), maxBytes), format: "jpeg" };
}

export async function normalizeUploadedImage(bytes: Uint8Array, maxBytes: number): Promise<EncodedImage> {
  const source = sharp(bytes).rotate().resize(SIZE, SIZE, { fit: "cover" });
  return { bytes: await encodeListingJpeg(source, maxBytes), format: "jpeg" };
}
