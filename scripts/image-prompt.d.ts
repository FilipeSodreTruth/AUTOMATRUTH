export type ImageSetItem = { key: string; label: string; objective: string; withGraphics?: boolean };
export const IMAGE_SET: ImageSetItem[];
export function buildPrompt(
  img: ImageSetItem,
  opts?: {
    title?: string;
    desc?: string;
    imageCount?: number;
    artDirection?: unknown;
    correction?: string;
    target?: "codex" | "openai";
  }
): string;
export function commonRules(target?: "codex" | "openai"): string;
export const FIDELITY: string;
export const FORBIDDEN_COPY: string;
export const BRAND_STYLE: string;
export const CATEGORY_AMBIANCE: string;
