export type ImageSetItem = { key: string; label: string; objective: string; withGraphics?: boolean };
export const IMAGE_SET: ImageSetItem[];
// Conjunto de imagens do projeto (lib/image-sets.ts). Desconhecido cai no padrao.
export function imageSetFor(setId?: string | null): ImageSetItem[];
export function buildPrompt(
  img: ImageSetItem,
  opts?: {
    title?: string;
    desc?: string;
    imageCount?: number;
    // Móveis: últimas imagens anexadas são guias de estilo; não entram em imageCount.
    styleReferenceCount?: number;
    artDirection?: unknown;
    correction?: string;
    target?: "codex" | "openai";
    sceneOnly?: boolean;
    // Ausente = "padrao" = comportamento historico; "moveis" usa seis prompts fixos.
    imageSet?: string;
    plainPrint?: boolean;
    sensitiveLevel?: number;
  }
): string;
export function commonRules(
  target?: "codex" | "openai",
  opts?: { sceneOnly?: boolean; grade?: boolean; comModelo?: boolean }
): string;
export const FIDELITY: string;
export const FORBIDDEN_COPY: string;
export const BRAND_STYLE: string;
export const CATEGORY_AMBIANCE: string;
export const POSE_APOIADA: string;
// Tira do rodape a promessa de LOGISTICA/VENDA que a descricao nao sustenta.
export function filtrarRodape(rotulos?: unknown): string[];
// Foto pedida por uma IDEIA aceita pelo operador (slots 5/6, lib/foto-ideas.ts).
export function buildIdeaPhotoPrompt(opts?: {
  ideia?: string;
  title?: string;
  desc?: string;
  artDirection?: unknown;
  correction?: string;
  imageCount?: number;
  target?: "codex" | "openai";
  // true quando a 1a foto anexada e a que sustenta a ideia (fotoBaseUrl).
  fotoBaseNaPrimeira?: boolean;
}): string;
