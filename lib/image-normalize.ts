// Normalizacao de foto ENVIADA PELO USUARIO para JPEG canonico. Celulares
// modernos geram JPEG "MPO" (Multi-Picture Object: HDR/gain-map com segunda
// imagem embutida), EXIF de 10KB+ e perfil P3 - navegadores abrem, mas a
// OpenAI recusa ("Unsupported image format: mpo" no robo / "Invalid image
// file or mode" no worker; caso real Cutelaria Fio de Ouro, 2026-08-11).
// Normalizar NA FONTE (upload) conserta todos os consumidores de uma vez:
// worker, robo local, export Bling/Tiny e a propria UI.
// Retorna null quando o sharp nao abre os bytes - o chamador mantem o
// arquivo original (zero regressao para formatos ja aceitos).

export const MAX_UPLOAD_DIM = 2048;

export type NormalizedImage = { bytes: Uint8Array; contentType: "image/jpeg"; ext: "jpg" };

// Conveniencia para as rotas de upload: normaliza quando possivel, senao
// devolve os bytes originais com o tipo/extensao informados pelo cliente.
export async function normalizeForUpload(
  input: Uint8Array | ArrayBuffer,
  fallbackType: string,
  fallbackExt: string
): Promise<{ bytes: Uint8Array; contentType: string; ext: string }> {
  const normalized = await normalizeUploadedImage(input);
  if (normalized) return normalized;
  return {
    bytes: input instanceof ArrayBuffer ? new Uint8Array(input) : input,
    contentType: fallbackType,
    ext: fallbackExt
  };
}

export async function normalizeUploadedImage(input: Uint8Array | ArrayBuffer): Promise<NormalizedImage | null> {
  try {
    const { default: sharp } = await import("sharp");
    const buf = Buffer.from(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
    const bytes = await sharp(buf)
      .rotate() // aplica a orientacao EXIF nos pixels (o metadado e descartado)
      .resize({ width: MAX_UPLOAD_DIM, height: MAX_UPLOAD_DIM, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer();
    return { bytes: new Uint8Array(bytes), contentType: "image/jpeg", ext: "jpg" };
  } catch {
    return null;
  }
}
