import type * as React from "react";
import { readFileSync } from "node:fs";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import type { ArtDirection } from "@/lib/image-art-direction";
import { buildCardModel, type CardModel, type SpecCardModel, type ReviewCardModel } from "@/lib/card-model";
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

// Painel branco translúcido reutilizado.
const panel = (extra: Record<string, unknown>) => ({
  display: "flex", flexDirection: "column", backgroundColor: "rgba(255,255,255,0.92)",
  borderRadius: 24, padding: 28, boxShadow: "0 8px 30px rgba(0,0,0,0.12)", ...extra,
});

function specTree(m: SpecCardModel): El {
  const { accent, secondary } = m.palette;
  return el("div", { display: "flex", width: SIZE, height: SIZE, padding: 40, fontFamily: "Inter" }, [
    el("div", panel({ width: 640, gap: 18 }), [
      el("div", { display: "flex", flexDirection: "column" }, [
        el("div", { fontSize: 48, fontWeight: 700, color: "#0f172a", lineHeight: 1.05 }, m.headline),
        m.subheadline ? el("div", { fontSize: 22, color: secondary, marginTop: 6 }, m.subheadline) : el("div", {}, ""),
      ]),
      el("div", { display: "flex", flexDirection: "column", gap: 14, marginTop: 8 }, m.items.map((it) =>
        el("div", { display: "flex", alignItems: "center", gap: 14 }, [
          iconImg(it.icon, accent, 34),
          el("div", { display: "flex", flexDirection: "column" }, [
            el("div", { fontSize: 26, fontWeight: 700, color: "#111827" }, it.title),
            it.desc ? el("div", { fontSize: 20, color: secondary }, it.desc) : el("div", {}, ""),
          ]),
        ])
      )),
      m.footer.length ? el("div", { display: "flex", gap: 16, marginTop: 12, flexWrap: "wrap" }, m.footer.map((f) =>
        el("div", { display: "flex", alignItems: "center", gap: 8, fontSize: 18, color: "#374151" }, [
          iconImg("circle-check", accent, 22),
          el("span", {}, f),
        ])
      )) : el("div", {}, ""),
    ]),
  ]);
}

function reviewTree(m: ReviewCardModel): El {
  const { accent, secondary } = m.palette;
  const star = `data:image/svg+xml;base64,${Buffer.from(resolveIconSvg("star", "#f59e0b").replace(/fill="none"/g, 'fill="#f59e0b"')).toString("base64")}`;
  return el("div", { display: "flex", width: SIZE, height: SIZE, padding: 40, fontFamily: "Inter" }, [
    el("div", { display: "flex", flexDirection: "column", width: 660, gap: 14 }, [
      el("div", panel({ gap: 2 }), [
        el("div", { fontSize: 40, fontWeight: 700, color: "#0f172a" }, m.headline),
        m.subheadline ? el("div", { fontSize: 20, color: secondary }, m.subheadline) : el("div", {}, ""),
      ]),
      ...m.reviews.map((rv) =>
        el("div", panel({ gap: 8, padding: 20 }), [
          el("div", { display: "flex", alignItems: "center", gap: 12 }, [
            el("div", { display: "flex", width: 44, height: 44, borderRadius: 22, backgroundColor: accent, color: "#fff", fontSize: 18, fontWeight: 700, alignItems: "center", justifyContent: "center" }, rv.initials || "•"),
            el("div", { display: "flex", gap: 2 }, [0,1,2,3,4].map(() => ({ type: "img", props: { width: 22, height: 22, src: star } }))),
            el("div", { display: "flex", marginLeft: "auto", backgroundColor: "#dcfce7", color: "#166534", fontSize: 14, padding: "4px 10px", borderRadius: 12 }, "Compra verificada"),
          ]),
          el("div", { fontSize: 20, color: "#1f2937" }, rv.text),
        ])
      ),
    ]),
  ]);
}

async function renderOverlayPng(model: CardModel): Promise<Buffer> {
  const tree = model.slot === "2-especificacoes" ? specTree(model) : reviewTree(model);
  const svg = await satori(tree as unknown as React.ReactNode, { width: SIZE, height: SIZE, fonts });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: SIZE } }).render().asPng());
}

// Gera o card final: cena (redimensionada a 1200²) + overlay do código, com teto de tamanho.
export async function renderInfoCard(opts: {
  scene: Uint8Array; artDirection: ArtDirection; slot: "2-especificacoes" | "3-avaliacoes";
}): Promise<{ bytes: Uint8Array; format: "png" | "jpeg"; width: 1200; height: 1200 } | null> {
  const model = buildCardModel(opts.artDirection, opts.slot);
  if (!model) return null;

  const overlay = await renderOverlayPng(model);
  const composited = sharp(Buffer.from(opts.scene)).resize(SIZE, SIZE, { fit: "cover" }).composite([{ input: overlay, top: 0, left: 0 }]);

  const png = await composited.png({ compressionLevel: 9 }).toBuffer();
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
