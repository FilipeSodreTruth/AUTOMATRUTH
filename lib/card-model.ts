import type { ArtDirection } from "@/lib/image-art-direction";
// Mesmo filtro que o prompt aplica (scripts/image-prompt.mjs). O modo composite
// desenha o rodape por CODIGO, sem passar pelo prompt - sem isto, "envio imediato"
// e "garantia de qualidade" chegavam na imagem por este caminho, que e justamente
// o unico onde nao ha modelo pra obedecer a instrucao.
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo); tipos em image-prompt.d.ts
import { filtrarRodape } from "../scripts/image-prompt.mjs";

export type Palette = { accent: string; secondary: string; neutral: string };
export type CardItem = { icon: string; title: string; desc: string };
export type ReviewItem = { initials: string; text: string };
export type SpecCardModel = {
  slot: "2-especificacoes"; headline: string; subheadline: string;
  items: CardItem[]; footer: string[]; palette: Palette;
};
export type ReviewCardModel = {
  slot: "3-avaliacoes"; headline: string; subheadline: string;
  reviews: ReviewItem[]; footer: string[]; palette: Palette;
};
export type CardModel = SpecCardModel | ReviewCardModel;

const DEFAULT_PALETTE: Palette = { accent: "#1f2937", secondary: "#64748b", neutral: "#f8fafc" };

function palette(ad: ArtDirection): Palette {
  return {
    accent: ad.cor_destaque?.hex?.trim() || DEFAULT_PALETTE.accent,
    secondary: ad.cor_secundaria?.hex?.trim() || DEFAULT_PALETTE.secondary,
    neutral: ad.neutro?.hex?.trim() || DEFAULT_PALETTE.neutral,
  };
}

export function buildCardModel(ad: ArtDirection, slot: "2-especificacoes" | "3-avaliacoes"): CardModel | null {
  const pal = palette(ad);
  if (slot === "2-especificacoes") {
    const s = ad.img2_specs || {};
    let items: CardItem[] = (s.itens || [])
      .filter((i) => i && (i.titulo || i.descricao))
      .slice(0, 7)
      .map((i) => ({ icon: (i as { icone?: string }).icone || "circle-check", title: (i.titulo || "").trim(), desc: (i.descricao || "").trim() }));
    if (items.length === 0) {
      items = (ad.beneficios || []).slice(0, 6).map((b) => ({ icon: "circle-check", title: String(b).trim(), desc: "" }));
    }
    return {
      slot, palette: pal,
      headline: (s.headline || ad.beneficios?.[0] || "Benefícios do produto").trim(),
      subheadline: (s.subheadline || "").trim(),
      items,
      footer: filtrarRodape(s.beneficios_rodape).slice(0, 4).map((x: string) => x.trim()),
    };
  }
  // 3-avaliacoes
  const r = ad.img3_avaliacoes || {};
  const cards = (r.cards || []).filter((c) => c && c.texto && c.texto.trim());
  if (cards.length === 0) return null; // nao fabrica prova social
  return {
    slot, palette: pal,
    headline: (r.headline || "Quem comprou recomenda").trim(),
    subheadline: (r.subheadline || "").trim(),
    reviews: cards.slice(0, 4).map((c) => ({ initials: (c.iniciais || "").trim(), text: (c.texto || "").trim() })),
    footer: filtrarRodape(r.beneficios_rodape).slice(0, 4).map((x: string) => x.trim()),
  };
}
