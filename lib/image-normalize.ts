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

// Lado do quadro das fotos vindas de anuncio do ML ("Usar no cadastro"). E a
// MESMA dimensao das 4 artes que a IA gera, entao a foto extra para de destoar
// na galeria e no anuncio. Foto do anuncio vem em qualquer proporcao (800x1200,
// 1500x900...) e antes entrava com a forma dela.
export const MARKETPLACE_SQUARE = 1200;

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

// Foto de ANUNCIO num quadro branco de 1200x1200, sem cortar nem deformar.
// `fit: contain` centraliza e preenche a sobra de branco; `flatten` resolve PNG
// com transparencia (sem ele o alpha vira preto no JPEG).
//
// NAO amplia (`withoutEnlargement`): foto de 600px vai pro centro do quadro em
// vez de ser esticada pra 1200. Esticada ela fica borrada, e foto borrada num
// anuncio e pior do que foto pequena e nitida.
//
// So o botao "Usar no cadastro" passa por aqui - foto que o operador sobe do PC
// dele continua no caminho normal (decisao do dono, 2026-09-01).
export async function normalizeMarketplaceSquare(input: Uint8Array | ArrayBuffer): Promise<NormalizedPng | null> {
  try {
    const { default: sharp } = await import("sharp");
    const buf = Buffer.from(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
    const bytes = await sharp(buf)
      .rotate()
      .resize({
        width: MARKETPLACE_SQUARE,
        height: MARKETPLACE_SQUARE,
        fit: "contain",
        withoutEnlargement: true,
        background: { r: 255, g: 255, b: 255, alpha: 1 }
      })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      // Foto extra (slot extra-*): sempre PNG, nunca webp - a Shopee rejeita webp.
      .png()
      .toBuffer();
    return { bytes: new Uint8Array(bytes), contentType: "image/png", ext: "png" };
  } catch {
    return null;
  }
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

export type NormalizedPng = { bytes: Uint8Array; contentType: "image/png"; ext: "png" };

// Fotos EXTRAS (components/ProductImagesPanel "Minhas fotos extras"): sempre PNG,
// nunca webp - a Shopee rejeita webp na exportacao. Diferente de normalizeUploadedImage
// (JPEG canonico, usado por own-images/robo/worker); aqui a foto entra como veio
// (arquivo ou link) e so troca de formato, sem forcar fundo branco nem JPEG.
export async function normalizeExtraPhoto(input: Uint8Array | ArrayBuffer): Promise<NormalizedPng | null> {
  try {
    const { default: sharp } = await import("sharp");
    const buf = Buffer.from(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
    const bytes = await sharp(buf)
      .rotate()
      .resize({ width: MAX_UPLOAD_DIM, height: MAX_UPLOAD_DIM, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    return { bytes: new Uint8Array(bytes), contentType: "image/png", ext: "png" };
  } catch {
    return null;
  }
}
