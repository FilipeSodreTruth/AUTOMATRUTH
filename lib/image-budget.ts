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

// Encoda dentro do teto: PNG por padrao; JPEG em degraus de qualidade se estourar.
// (Movida de lib/card-compositor.ts; maxBytes agora e parametro.)
export async function encodeWithinBudget(png: Buffer, maxBytes: number): Promise<EncodedImage> {
  if (png.byteLength <= maxBytes) {
    return { bytes: new Uint8Array(png), format: "png" };
  }
  for (const quality of [92, 85, 80, 72, 65, 55]) {
    const jpg = await sharp(png).jpeg({ quality }).toBuffer();
    if (jpg.byteLength <= maxBytes || quality === 55) {
      return { bytes: new Uint8Array(jpg), format: "jpeg" };
    }
  }
  return { bytes: new Uint8Array(png), format: "png" };
}

// Normaliza uma imagem crua (slots 1/4 do robo) para 1200x1200 e aplica o teto.
export async function normalizeUploadedImage(bytes: Uint8Array, maxBytes: number): Promise<EncodedImage> {
  const png = await sharp(Buffer.from(bytes)).resize(SIZE, SIZE, { fit: "cover" }).png({ compressionLevel: 9 }).toBuffer();
  return encodeWithinBudget(png, maxBytes);
}
