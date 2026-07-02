import { readFileSync } from "node:fs";
import { join } from "node:path";

// Lista curada (= arquivos em assets/icons). O diretor de arte escolhe daqui;
// o compositor cai no fallback quando o nome nao existe.
export const CURATED_ICONS = [
  "circle-check", "shield-check", "zap", "droplet", "ruler", "feather", "package",
  "wrench", "thermometer", "battery", "leaf", "sparkles", "timer", "scissors",
  "heart", "award", "lock", "volume-x", "wifi", "sun", "moon", "flame", "snowflake",
  "wind", "gauge", "settings", "star", "recycle", "shield", "plug", "smartphone", "monitor",
] as const;

const FALLBACK = "circle-check";
const ICONS_DIR = join(process.cwd(), "assets", "icons");
export const FONT_REGULAR_PATH = join(process.cwd(), "assets", "fonts", "inter-regular.woff");
export const FONT_BOLD_PATH = join(process.cwd(), "assets", "fonts", "inter-bold.woff");

const cache = new Map<string, string>();

// Devolve o SVG do icone recolorido (stroke = color). Nome fora da lista -> fallback.
export function resolveIconSvg(name: string, color: string): string {
  const key = `${name}|${color}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const safeName = (CURATED_ICONS as readonly string[]).includes(name) ? name : FALLBACK;
  let raw: string;
  try {
    raw = readFileSync(join(ICONS_DIR, `${safeName}.svg`), "utf8");
  } catch {
    raw = readFileSync(join(ICONS_DIR, `${FALLBACK}.svg`), "utf8");
  }
  // Lucide usa stroke="currentColor"; troca pela cor pedida.
  const colored = raw.replace(/currentColor/g, color);
  cache.set(key, colored);
  return colored;
}
