import type * as React from "react";
import { readFileSync } from "node:fs";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import type { ArtDirection } from "@/lib/image-art-direction";
import { buildCardModel, type CardModel, type SpecCardModel, type ReviewCardModel, type ReviewItem } from "@/lib/card-model";
import { resolveIconSvg, FONT_REGULAR_PATH, FONT_BOLD_PATH } from "@/lib/card-icons";

const SIZE = 1200;
const MAX_BYTES = 2_900_000;

const fonts = [
  { name: "Inter", data: readFileSync(FONT_REGULAR_PATH), weight: 400 as const, style: "normal" as const },
  { name: "Inter", data: readFileSync(FONT_BOLD_PATH), weight: 700 as const, style: "normal" as const },
];

// Helper de elemento Satori (evita JSX num .ts).
type El = { type: string; props: Record<string, unknown> };
function el(type: string, style: Record<string, unknown>, children?: unknown): El {
  return { type, props: { style, children } };
}
// Icone como <img> data-URI (Satori nao parseia SVG cru; aceita img src data-uri).
function iconImg(name: string, color: string, size: number): El {
  const dataUri = `data:image/svg+xml;base64,${Buffer.from(resolveIconSvg(name, color)).toString("base64")}`;
  return { type: "img", props: { width: size, height: size, src: dataUri } };
}

const PAD = 56;
const STAR = `data:image/svg+xml;base64,${Buffer.from(resolveIconSvg("star", "#f59e0b").replace(/fill="none"/g, 'fill="#f59e0b"')).toString("base64")}`;

// --- Cor do fundo (tint bem claro da cor de destaque, estilo do card alvo) ---
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = (hex || "#111827").replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const v = parseInt(n, 16);
  return Number.isFinite(v) ? { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 } : { r: 17, g: 24, b: 39 };
}
// Mistura a cor com branco (keep = fracao da cor mantida) -> tom bem claro on-brand.
function lightTintRgb(hex: string, keep = 0.07): { r: number; g: number; b: number } {
  const { r, g, b } = hexToRgb(hex);
  const mix = (c: number) => Math.round(255 * (1 - keep) + c * keep);
  return { r: mix(r), g: mix(g), b: mix(b) };
}

// Recorta o produto da cena (quadrado, cover) com bordas esfumadas via mascara
// desfocada + blend "dest-in", pra fundir no fundo claro sem retangulo visivel.
async function featherProduct(scene: Uint8Array, size: number, feather: number): Promise<Buffer> {
  const inset = Math.round(feather * 0.9);
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
    `<rect x="${inset}" y="${inset}" width="${size - 2 * inset}" height="${size - 2 * inset}" rx="48" ry="48" fill="#ffffff"/>` +
    `</svg>`
  );
  const blurredMask = await sharp(mask).blur(feather * 0.6).toBuffer();
  return sharp(Buffer.from(scene))
    .resize(size, size, { fit: "cover" })
    .ensureAlpha()
    .composite([{ input: blurredMask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

// Icone dentro de uma caixa arredondada de borda (estilo do card alvo).
function iconBox(name: string, accent: string): El {
  return el("div", {
    display: "flex", width: 58, height: 58, borderRadius: 15,
    borderWidth: 2, borderStyle: "solid", borderColor: accent,
    alignItems: "center", justifyContent: "center", flexShrink: 0,
  }, [iconImg(name, accent, 30)]);
}

// Barra de rodapé solida (cor de destaque, texto branco, divisores).
function footerBar(items: string[], accent: string): El {
  const children: unknown[] = [];
  items.forEach((f, i) => {
    if (i > 0) children.push(el("div", { display: "flex", width: 1, height: 26, backgroundColor: "rgba(255,255,255,0.45)" }, ""));
    children.push(el("div", { display: "flex", fontSize: 25, fontWeight: 700, color: "#ffffff", paddingLeft: 24, paddingRight: 24 }, f));
  });
  return el("div", {
    display: "flex", position: "absolute", bottom: 0, left: 0, width: SIZE, height: 96,
    backgroundColor: accent, alignItems: "center", justifyContent: "center",
  }, children);
}

function specTree(m: SpecCardModel): El {
  const { accent } = m.palette;
  return el("div", { display: "flex", position: "relative", width: SIZE, height: SIZE, fontFamily: "Inter" }, [
    el("div", { display: "flex", flexDirection: "column", position: "relative", width: 600, paddingTop: PAD, paddingLeft: PAD, paddingRight: 16, paddingBottom: 150 }, [
      el("div", { display: "flex", fontSize: 70, fontWeight: 700, color: accent, lineHeight: 1.03 }, m.headline),
      m.subheadline ? el("div", { display: "flex", fontSize: 32, color: "#6b7280", marginTop: 12 }, m.subheadline) : el("div", { display: "flex" }, ""),
      el("div", { display: "flex", flexDirection: "column", gap: 24, marginTop: 38 }, m.items.map((it) =>
        el("div", { display: "flex", alignItems: "center", gap: 20 }, [
          iconBox(it.icon, accent),
          el("div", { display: "flex", flexDirection: "column" }, [
            el("div", { display: "flex", fontSize: 33, fontWeight: 700, color: "#1f2937", lineHeight: 1.05 }, it.title),
            it.desc ? el("div", { display: "flex", fontSize: 25, color: "#6b7280", marginTop: 2 }, it.desc) : el("div", { display: "flex" }, ""),
          ]),
        ])
      )),
    ]),
    m.footer.length ? footerBar(m.footer, accent) : el("div", { display: "flex" }, ""),
  ]);
}

// Card branco de avaliacao (circulo de iniciais + 5 estrelas + texto).
function reviewCard(rv: ReviewItem, accent: string): El {
  return el("div", {
    display: "flex", flexDirection: "column", backgroundColor: "#ffffff", borderRadius: 20,
    borderWidth: 1, borderStyle: "solid", borderColor: "#ececec", paddingTop: 20, paddingBottom: 20, paddingLeft: 22, paddingRight: 22, gap: 10,
  }, [
    el("div", { display: "flex", alignItems: "center", gap: 14 }, [
      el("div", { display: "flex", width: 54, height: 54, borderRadius: 27, backgroundColor: accent, color: "#ffffff", fontSize: 20, fontWeight: 700, alignItems: "center", justifyContent: "center", flexShrink: 0 }, rv.initials || "•"),
      el("div", { display: "flex", gap: 3 }, [0, 1, 2, 3, 4].map(() => ({ type: "img", props: { width: 26, height: 26, src: STAR } }))),
    ]),
    el("div", { display: "flex", fontSize: 23, color: "#374151", lineHeight: 1.25 }, rv.text),
  ]);
}

function reviewTree(m: ReviewCardModel): El {
  const { accent } = m.palette;
  return el("div", { display: "flex", position: "relative", width: SIZE, height: SIZE, fontFamily: "Inter" }, [
    el("div", { display: "flex", flexDirection: "column", position: "relative", width: 640, paddingTop: PAD, paddingLeft: PAD, paddingRight: 16, paddingBottom: PAD, gap: 14 }, [
      el("div", { display: "flex", flexDirection: "column" }, [
        el("div", { display: "flex", fontSize: 70, fontWeight: 700, color: accent, lineHeight: 1.03 }, m.headline),
        m.subheadline ? el("div", { display: "flex", fontSize: 30, color: "#6b7280", marginTop: 8 }, m.subheadline) : el("div", { display: "flex" }, ""),
      ]),
      el("div", { display: "flex", flexDirection: "column", gap: 14, marginTop: 6 }, m.reviews.map((rv) => reviewCard(rv, accent))),
      m.footer.length ? el("div", { display: "flex", gap: 20, marginTop: 4, flexWrap: "wrap" }, m.footer.map((f) =>
        el("div", { display: "flex", alignItems: "center", gap: 8, fontSize: 20, color: "#4b5563" }, [
          iconImg("circle-check", accent, 22),
          el("span", { display: "flex" }, f),
        ])
      )) : el("div", { display: "flex" }, ""),
    ]),
  ]);
}

async function renderOverlayPng(model: CardModel): Promise<Buffer> {
  const tree = model.slot === "2-especificacoes" ? specTree(model) : reviewTree(model);
  const svg = await satori(tree as unknown as React.ReactNode, { width: SIZE, height: SIZE, fonts });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: SIZE } }).render().asPng());
}

// Gera o card final. O CÓDIGO monta a composição (não confiamos na IA pra
// posicionar): fundo claro on-brand + produto (da cena) recortado à DIREITA
// com bordas esfumadas + camada de texto à esquerda. Com teto de tamanho.
export async function renderInfoCard(opts: {
  scene: Uint8Array; artDirection: ArtDirection; slot: "2-especificacoes" | "3-avaliacoes";
}): Promise<{ bytes: Uint8Array; format: "png" | "jpeg"; width: 1200; height: 1200 } | null> {
  const model = buildCardModel(opts.artDirection, opts.slot);
  if (!model) return null;

  // Amostra a cor do FUNDO da cena (canto superior-esquerdo, longe do produto
  // centralizado) e usa como fundo do card -> a borda esfumada do produto funde
  // sem emenda. Fallback: tint claro da cor de destaque.
  let bg: { r: number; g: number; b: number };
  try {
    const px = await sharp(Buffer.from(opts.scene)).extract({ left: 10, top: 10, width: 90, height: 90 }).resize(1, 1).removeAlpha().raw().toBuffer();
    bg = { r: px[0], g: px[1], b: px[2] };
  } catch {
    bg = lightTintRgb(model.palette.accent, 0.07);
  }
  // Card 3 (avaliacoes) usa produto um pouco menor -> os cards brancos respiram
  // e os dois cards ficam visivelmente diferentes um do outro.
  const prodSize = opts.slot === "2-especificacoes" ? 760 : 700;
  const product = await featherProduct(opts.scene, prodSize, 90);
  const prodLeft = SIZE - prodSize + 96; // avança pra direita (parte sai do quadro) -> produto fica na metade direita
  const prodTop = Math.round((SIZE - prodSize) / 2);

  const overlay = await renderOverlayPng(model);
  const composited = sharp({
    create: { width: SIZE, height: SIZE, channels: 4, background: { r: bg.r, g: bg.g, b: bg.b, alpha: 1 } },
  }).composite([
    { input: product, top: prodTop, left: prodLeft },
    { input: overlay, top: 0, left: 0 },
  ]);

  return encodeWithinBudget(await composited.png({ compressionLevel: 9 }).toBuffer());
}

type CardImage = { bytes: Uint8Array; format: "png" | "jpeg"; width: 1200; height: 1200 };

// Encoda dentro do teto de tamanho: PNG por padrao; JPEG em degraus se estourar.
async function encodeWithinBudget(png: Buffer): Promise<CardImage> {
  if (png.byteLength <= MAX_BYTES) {
    return { bytes: new Uint8Array(png), format: "png", width: SIZE, height: SIZE };
  }
  for (const quality of [92, 85, 80, 72, 65, 55]) {
    const jpg = await sharp(png).jpeg({ quality }).toBuffer();
    if (jpg.byteLength <= MAX_BYTES || quality === 55) {
      return { bytes: new Uint8Array(jpg), format: "jpeg", width: SIZE, height: SIZE };
    }
  }
  return { bytes: new Uint8Array(png), format: "png", width: SIZE, height: SIZE };
}

// Modo "ai": a IA ja desenhou o card INTEIRO (com texto). Aqui so normalizamos
// pra 1200x1200 e aplicamos o teto de tamanho. Nunca retorna null.
export async function finalizeAiCard(imageBytes: Uint8Array): Promise<CardImage> {
  const png = await sharp(Buffer.from(imageBytes)).resize(SIZE, SIZE, { fit: "cover" }).png({ compressionLevel: 9 }).toBuffer();
  return encodeWithinBudget(png);
}
