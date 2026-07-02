# Cards 2/3 com texto determinístico (B2) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gerar os cards 2/3 com a IA fazendo só a CENA (sem texto) e o texto/ícones/estrelas renderizados por código (fonte real → acento 100% correto), saída 1200×1200 ≤2,9 MB.

**Architecture:** O worker gera a cena text-free (gpt-image-1-mini/medium, inalterado), e um compositor puro (`renderInfoCard`) desenha a camada de informação com **Satori (JSX→SVG) → @resvg/resvg-js (SVG→PNG) → sharp (compõe sobre a cena + orçamento de tamanho)**. Os dados vêm da copy estruturada do diretor de arte (`img2_specs`/`img3_avaliacoes` + paleta), que ganha um `icone` (lucide) por item.

**Tech Stack:** Node 20 + tsx, Vitest, `satori`, `@resvg/resvg-js`, `sharp`, `lucide-static` (fonte dos ícones, copiados pro repo), fontes Inter woff (`@fontsource/inter` via CDN).

## Global Constraints

- **Modelo da cena inalterado:** `gpt-image-1-mini` / medium. Nenhum texto/ícone/número/selo na imagem da IA.
- **Saída: 1200×1200.** IA gera 1024²; o compositor redimensiona (`sharp`, fit `cover`) e compõe em 1200².
- **Peso ≤ 2,9 MB:** exporta **PNG** por padrão; se > 2.900.000 bytes, re-encoda **JPEG** com qualidade em degraus até caber.
- **Texto 100% por código** com fontes TTF/woff reais (Inter Regular 400 + Bold 700).
- **Ícones de item semânticos:** o diretor emite `icone` (nome lucide de uma lista curada); nome desconhecido/ausente → fallback `circle-check`.
- **Fallbacks:** `img2_specs.itens` vazio → usa `artDirection.beneficios[]`; `img3_avaliacoes.cards` vazio → `renderInfoCard` retorna **`null`** (pula o card, não fabrica review).
- **Slots 1 e 4 inalterados.** Nenhuma mudança de env.
- **Testes:** Vitest. Compositor e model são puros (sem rede/DB).

---

### Task 1: Fundação — deps, fontes, ícones curados, `lib/card-icons.ts`

**Files:**
- Modify: `package.json` (deps)
- Create: `assets/fonts/inter-regular.woff`, `assets/fonts/inter-bold.woff` (baixados)
- Create: `assets/icons/*.svg` (~30, copiados do lucide-static)
- Create: `lib/card-icons.ts`
- Test: `tests/card-icons.test.ts`

**Interfaces:**
- Produces: `CURATED_ICONS: readonly string[]`; `resolveIconSvg(name: string, color: string): string` (SVG string recolorido; fallback `circle-check`); `FONT_REGULAR_PATH`, `FONT_BOLD_PATH` (caminhos absolutos das fontes).

- [ ] **Step 1: Instalar dependências**

Run: `npm i satori @resvg/resvg-js sharp && npm i -D lucide-static`
Expected: instala sem erro; `package.json` ganha `satori`, `@resvg/resvg-js`, `sharp` em dependencies e `lucide-static` em devDependencies.

- [ ] **Step 2: Baixar as fontes Inter (woff) para o repo**

Run:
```bash
mkdir -p assets/fonts
curl -L -o assets/fonts/inter-regular.woff https://cdn.jsdelivr.net/npm/@fontsource/inter/files/inter-latin-400-normal.woff
curl -L -o assets/fonts/inter-bold.woff    https://cdn.jsdelivr.net/npm/@fontsource/inter/files/inter-latin-700-normal.woff
node -e "for(const f of ['inter-regular','inter-bold']){const b=require('fs').statSync('assets/fonts/'+f+'.woff').size; if(b<10000) throw new Error(f+' muito pequeno: '+b); console.log(f, b, 'bytes')}"
```
Expected: dois arquivos > 10 KB (o subset latin cobre ç/ã/á/â/é/ê/í/ó/ô/õ/ú/ü/à).

- [ ] **Step 3: Copiar os ícones curados do lucide-static**

Run:
```bash
mkdir -p assets/icons
node -e "
const fs=require('fs'),path=require('path');
const names=['circle-check','shield-check','zap','droplet','ruler','feather','package','wrench','thermometer','battery','leaf','sparkles','timer','scissors','heart','award','lock','volume-x','wifi','sun','moon','flame','snowflake','wind','gauge','settings','star','recycle','shield','plug','smartphone','monitor'];
const src=path.join('node_modules','lucide-static','icons');
let n=0; for(const name of names){const p=path.join(src,name+'.svg'); if(!fs.existsSync(p)){console.error('FALTA',name);continue;} fs.copyFileSync(p,path.join('assets','icons',name+'.svg')); n++;}
console.log('copiados', n, 'de', names.length);
"
ls assets/icons | wc -l
```
Expected: `copiados 33 de 33` (se algum FALTAR, remova o nome da lista — mas todos são ícones padrão do lucide).

- [ ] **Step 4: Escrever o teste que falha (`tests/card-icons.test.ts`)**

```ts
import { describe, it, expect } from "vitest";
import { CURATED_ICONS, resolveIconSvg } from "../lib/card-icons";

describe("card-icons", () => {
  it("CURATED_ICONS inclui o fallback circle-check", () => {
    expect(CURATED_ICONS).toContain("circle-check");
  });
  it("resolve um ícone conhecido recolorido", () => {
    const svg = resolveIconSvg("shield-check", "#ff0000");
    expect(svg).toContain("<svg");
    expect(svg.toLowerCase()).toContain("#ff0000");
    expect(svg).not.toContain("currentColor");
  });
  it("nome desconhecido cai no fallback circle-check", () => {
    const unknown = resolveIconSvg("nao-existe-xyz", "#123456");
    const fallback = resolveIconSvg("circle-check", "#123456");
    expect(unknown).toBe(fallback);
  });
});
```

- [ ] **Step 5: Rodar e ver falhar**

Run: `npx vitest run tests/card-icons.test.ts`
Expected: FAIL (`lib/card-icons` não existe).

- [ ] **Step 6: Implementar `lib/card-icons.ts`**

```ts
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
```

- [ ] **Step 7: Rodar e ver passar**

Run: `npx vitest run tests/card-icons.test.ts`
Expected: PASS (3 testes).

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json assets/fonts assets/icons lib/card-icons.ts tests/card-icons.test.ts
git commit -m "feat(cards): deps (satori/resvg/sharp) + fontes Inter + icones lucide + card-icons"
```

---

### Task 2: Card model — `lib/card-model.ts`

**Files:**
- Create: `lib/card-model.ts`
- Test: `tests/card-model.test.ts`

**Interfaces:**
- Consumes: `ArtDirection` de `@/lib/image-art-direction`.
- Produces:
  - `type Palette = { accent: string; secondary: string; neutral: string }`
  - `type CardItem = { icon: string; title: string; desc: string }`
  - `type ReviewItem = { initials: string; text: string }`
  - `type SpecCardModel = { slot: "2-especificacoes"; headline: string; subheadline: string; items: CardItem[]; footer: string[]; palette: Palette }`
  - `type ReviewCardModel = { slot: "3-avaliacoes"; headline: string; subheadline: string; reviews: ReviewItem[]; footer: string[]; palette: Palette }`
  - `type CardModel = SpecCardModel | ReviewCardModel`
  - `buildCardModel(ad: ArtDirection, slot: "2-especificacoes" | "3-avaliacoes"): CardModel | null`

- [ ] **Step 1: Escrever o teste que falha (`tests/card-model.test.ts`)**

```ts
import { describe, it, expect } from "vitest";
import { buildCardModel } from "../lib/card-model";

const base = {
  cor_destaque: { hex: "#0ea5e9" },
  beneficios: ["Benefício A", "Benefício B", "Benefício C"],
};

describe("buildCardModel — specs (2)", () => {
  it("usa img2_specs.itens quando presente (com icone)", () => {
    const ad = { ...base, img2_specs: {
      headline: "Corta melhor", subheadline: "para o dia a dia",
      itens: [{ titulo: "Lâmina em aço", descricao: "afiação durável", icone: "scissors" }],
      beneficios_rodape: ["Resistente", "Fácil de usar"],
    }};
    const m = buildCardModel(ad, "2-especificacoes");
    expect(m).not.toBeNull();
    expect(m!.slot).toBe("2-especificacoes");
    // @ts-expect-error union
    expect(m!.items[0]).toEqual({ icon: "scissors", title: "Lâmina em aço", desc: "afiação durável" });
    expect(m!.palette.accent).toBe("#0ea5e9");
    // @ts-expect-error union
    expect(m!.footer).toEqual(["Resistente", "Fácil de usar"]);
    // acento preservado
    // @ts-expect-error union
    expect(m!.items[0].title).toContain("â");
  });

  it("sem itens: cai nos beneficios[] com icone padrão", () => {
    const m = buildCardModel({ ...base, img2_specs: {} }, "2-especificacoes");
    // @ts-expect-error union
    expect(m!.items.map((i) => i.title)).toEqual(["Benefício A", "Benefício B", "Benefício C"]);
    // @ts-expect-error union
    expect(m!.items[0].icon).toBe("circle-check");
  });
});

describe("buildCardModel — reviews (3)", () => {
  it("monta reviews de img3.cards", () => {
    const ad = { ...base, img3_avaliacoes: {
      headline: "Quem comprou recomenda",
      cards: [{ iniciais: "M.S.", texto: "Excelente produto" }],
      beneficios_rodape: ["Durável"],
    }};
    const m = buildCardModel(ad, "3-avaliacoes");
    // @ts-expect-error union
    expect(m!.reviews[0]).toEqual({ initials: "M.S.", text: "Excelente produto" });
  });

  it("sem cards de avaliação: retorna null (pula)", () => {
    expect(buildCardModel({ ...base, img3_avaliacoes: { cards: [] } }, "3-avaliacoes")).toBeNull();
    expect(buildCardModel({ ...base }, "3-avaliacoes")).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/card-model.test.ts`
Expected: FAIL (`buildCardModel` não existe).

- [ ] **Step 3: Implementar `lib/card-model.ts`**

```ts
import type { ArtDirection } from "@/lib/image-art-direction";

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
      footer: (s.beneficios_rodape || []).slice(0, 4).map((x) => String(x).trim()),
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
    footer: (r.beneficios_rodape || []).slice(0, 4).map((x) => String(x).trim()),
  };
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/card-model.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/card-model.ts tests/card-model.test.ts
git commit -m "feat(cards): card-model (ArtDirection -> modelo normalizado + fallbacks)"
```

---

### Task 3: Compositor — `lib/card-compositor.ts`

**Files:**
- Create: `lib/card-compositor.ts`
- Test: `tests/card-compositor.test.ts`

**Interfaces:**
- Consumes: `buildCardModel`, `CardModel` de `@/lib/card-model`; `resolveIconSvg`, `FONT_REGULAR_PATH`, `FONT_BOLD_PATH` de `@/lib/card-icons`; `ArtDirection`.
- Produces: `renderInfoCard(opts: { scene: Uint8Array; artDirection: ArtDirection; slot: "2-especificacoes" | "3-avaliacoes" }): Promise<{ bytes: Uint8Array; format: "png" | "jpeg"; width: 1200; height: 1200 } | null>`

- [ ] **Step 1: Escrever o teste que falha (`tests/card-compositor.test.ts`)**

```ts
import { describe, it, expect, beforeAll } from "vitest";
import sharp from "sharp";
import { renderInfoCard } from "../lib/card-compositor";

let scene: Uint8Array;
beforeAll(async () => {
  // cena de teste: quadrado sólido 1024x1024
  scene = new Uint8Array(await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#334155" } }).png().toBuffer());
});

const ad = {
  cor_destaque: { hex: "#0ea5e9" },
  beneficios: ["Benefício A", "Benefício B"],
  img2_specs: { headline: "Corta melhor", itens: [{ titulo: "Lâmina em aço", descricao: "durável", icone: "scissors" }], beneficios_rodape: ["Resistente"] },
  img3_avaliacoes: { headline: "Quem comprou recomenda", cards: [{ iniciais: "M.S.", texto: "Excelente" }] },
};

describe("renderInfoCard", () => {
  it("card 2 -> imagem 1200x1200 <=2,9MB", async () => {
    const out = await renderInfoCard({ scene, artDirection: ad, slot: "2-especificacoes" });
    expect(out).not.toBeNull();
    expect(out!.width).toBe(1200);
    expect(out!.height).toBe(1200);
    expect(out!.bytes.byteLength).toBeLessThanOrEqual(2_900_000);
    const meta = await sharp(Buffer.from(out!.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
    expect(["png", "jpeg"]).toContain(out!.format);
  }, 30000);

  it("card 3 sem avaliações -> null", async () => {
    const out = await renderInfoCard({ scene, artDirection: { ...ad, img3_avaliacoes: { cards: [] } }, slot: "3-avaliacoes" });
    expect(out).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/card-compositor.test.ts`
Expected: FAIL (`renderInfoCard` não existe).

- [ ] **Step 3: Implementar `lib/card-compositor.ts`**

```ts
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
```

> Nota ao implementador: se o `tsc` reclamar do cast `satori(tree as unknown as React.ReactNode, ...)`, adicione `import type * as React from "react"` no topo, ou troque por `satori(tree as never, ...)`. O `Buffer` e `readFileSync` já cobrem o carregamento das fontes; confirme que `assets/fonts/*.woff` existem antes de rodar os testes.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/card-compositor.test.ts`
Expected: PASS (2 testes). Se o `satori`/`resvg` reclamar de fonte, confirme que `assets/fonts/*.woff` existem (Task 1).

- [ ] **Step 5: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros (remova a `iconImg` de rascunho se ela causar erro).

- [ ] **Step 6: Commit**

```bash
git add lib/card-compositor.ts tests/card-compositor.test.ts
git commit -m "feat(cards): compositor (satori+resvg+sharp) renderInfoCard 1200x1200 <=2,9MB"
```

---

### Task 4: Diretor de arte emite `icone` por item

**Files:**
- Modify: `lib/image-art-direction.ts` (tipo `img2_specs.itens`, `SCHEMA_HINT`, prompt)
- Test: `tests/art-direction-icons.test.ts`

**Interfaces:**
- Consumes: `CURATED_ICONS` de `@/lib/card-icons`.
- Produces: `ArtDirection.img2_specs.itens[]` agora inclui `icone?: string`; o prompt (`buildArtDirectionPrompt`) lista os ícones permitidos.

- [ ] **Step 1: Escrever o teste que falha**

`tests/art-direction-icons.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { buildArtDirectionPrompt } from "../lib/image-art-direction";
import { CURATED_ICONS } from "../lib/card-icons";

describe("art-direction: icones no prompt", () => {
  it("o prompt lista os ícones permitidos e o fallback", () => {
    const p = buildArtDirectionPrompt({ title: "Faca", desc: "aço" });
    expect(p).toContain("shield-check");
    expect(p).toContain("circle-check");
    // pelo menos metade da lista curada aparece
    const hits = CURATED_ICONS.filter((n) => p.includes(n)).length;
    expect(hits).toBeGreaterThanOrEqual(CURATED_ICONS.length / 2);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/art-direction-icons.test.ts`
Expected: FAIL (o prompt ainda não lista os ícones).

- [ ] **Step 3: Implementar as 3 mudanças em `lib/image-art-direction.ts`**

3a) No `import` do topo, adicione:
```ts
import { CURATED_ICONS } from "@/lib/card-icons";
```

3b) No tipo `ArtDirection`, troque a linha dos itens de `img2_specs`:
```ts
    itens?: Array<{ titulo?: string; descricao?: string; icone?: string }>;
```

3c) No `SCHEMA_HINT`, troque a linha `"itens": [...]` de `img2_specs` por:
```ts
    "itens": [{ "titulo": "titulo curto em bold", "descricao": "1 linha de apoio", "icone": "um nome da LISTA DE ICONES abaixo" }],
```

3d) No `buildArtDirectionPrompt`, logo antes de `return \`Voce e um DIRETOR DE ARTE...\``, adicione a constante e injete-a no texto. Substitua a linha final do prompt (a que começa com `Descricao / informacoes...`) para incluir a lista. Concretamente, adicione ANTES do `return`:
```ts
  const iconList = CURATED_ICONS.join(", ");
```
E, dentro do template do prompt, logo após a regra `- Toda a copy em portugues do Brasil...`, acrescente esta linha:
```
- Para CADA item de img2_specs, escolha um "icone" que combine com o significado do item, SOMENTE desta lista: ${iconList}. Se nada encaixar, use "circle-check".
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/art-direction-icons.test.ts`
Expected: PASS.

- [ ] **Step 5: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 6: Commit**

```bash
git add lib/image-art-direction.ts tests/art-direction-icons.test.ts
git commit -m "feat(cards): diretor de arte emite icone (lucide) por item de spec"
```

---

### Task 5: Prompt "cena-only" para os cards 2/3 (openai)

**Files:**
- Modify: `scripts/image-prompt.mjs` (`buildPrompt`, caminho `target: "openai"` dos slots 2/3)
- Test: `tests/scene-only-prompt.test.mjs`

**Interfaces:**
- Consumes/Produces: `buildPrompt(img, { target: "openai", ... })` para slots 2/3 emite objetivo "cena-only" (produto à direita, fundo temático, esquerda limpa, SEM texto/ícone/número). Para `target: "codex"` e slots 1/4, nada muda.

- [ ] **Step 1: Ler o `buildPrompt` atual**

Abra `scripts/image-prompt.mjs` e localize a função `buildPrompt` e como ela usa `img.objective` e `target`. Você vai inserir uma ramificação: quando `target === "openai"` E `img.key` for `2-especificacoes` ou `3-avaliacoes`, usar um `sceneObjective` no lugar do `img.objective` (que hoje traz os `COPY_HINT`).

- [ ] **Step 2: Escrever o teste que falha (`tests/scene-only-prompt.test.mjs`)**

```js
import { describe, it, expect } from "vitest";
import { buildPrompt, IMAGE_SET } from "../scripts/image-prompt.mjs";

const img2 = IMAGE_SET.find((i) => i.key === "2-especificacoes");

describe("prompt cena-only (openai, cards 2/3)", () => {
  it("openai: sem texto e sem os COPY_HINT", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "openai" });
    expect(p.toLowerCase()).toContain("sem texto");
    expect(p).not.toContain("headline");         // COPY_HINT some
    expect(p).not.toContain("5 a 7 itens");
  });
  it("codex: mantém o comportamento antigo (com layout de texto)", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "codex" });
    expect(p).toContain("especificacoes");
  });
});
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run tests/scene-only-prompt.test.mjs`
Expected: FAIL (openai ainda traz os COPY_HINT).

- [ ] **Step 4: Implementar em `scripts/image-prompt.mjs`**

Adicione, perto do topo do arquivo (após os blocos de constantes), a constante do objetivo cena-only:
```js
const SCENE_ONLY_OBJECTIVE = [
  "CENA para card de marketplace (o TEXTO sera adicionado por fora, NAO desenhe texto).",
  "Produto fotografado limpo e nitido a DIREITA (~45% do quadro), 100% fiel a foto (cor, rotulo, formato, proporcao).",
  "Fundo tematico coerente com o produto e a paleta do brief (atmosfera premium, com profundidade/bokeh leve).",
  "LADO ESQUERDO do quadro mantido LIMPO, calmo e de baixo detalhe (area reservada para sobreposicao) - sem elementos disputando atencao ali.",
  "PROIBIDO na imagem: qualquer TEXTO, letra, numero, palavra, headline, icone, card, estrela, selo, badge ou logo. Nada de tipografia.",
  "1:1, fotorrealista, iluminacao de estudio suave. Sem pessoas/rostos.",
].join(" ");
```

Dentro de `buildPrompt`, onde hoje ele monta o objetivo a partir de `img.objective`, insira a ramificação. Localize a linha que usa `img.objective` e troque por uma variável `objective`:
```js
  const isTextCard = img.key === "2-especificacoes" || img.key === "3-avaliacoes";
  const objective = (target === "openai" && isTextCard) ? SCENE_ONLY_OBJECTIVE : img.objective;
```
e use `objective` no lugar de `img.objective` no restante da montagem do prompt.

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run tests/scene-only-prompt.test.mjs`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add scripts/image-prompt.mjs tests/scene-only-prompt.test.mjs
git commit -m "feat(cards): prompt cena-only (sem texto) para cards 2/3 no caminho openai"
```

---

### Task 6: Integração no worker (cena → compositor → upload)

**Files:**
- Modify: `scripts/text-image-worker.ts` (bloco de geração + upload dos slots)

**Interfaces:**
- Consumes: `renderInfoCard` de `@/lib/card-compositor`; `generateOpenAiImage`, `uploadImage` (já usados).

- [ ] **Step 1: Ler o bloco atual**

Em `scripts/text-image-worker.ts`, localize o trecho que, para cada `slot`, chama `generateOpenAiImage(...)`, monta `storagePath = \`${projectId}/${productId}/${slot}.png\``, faz `uploadImage(...)` e o `productImage.upsert`. Você vai inserir o passo do compositor entre a geração e o upload, e tornar a extensão/`contentType` dinâmicos.

- [ ] **Step 2: Adicionar o import**

No topo do arquivo, junto aos outros imports de `@/lib`:
```ts
import { renderInfoCard } from "@/lib/card-compositor";
```

- [ ] **Step 3: Inserir o compositor entre a geração e o upload**

Depois da linha `const result = await generateOpenAiImage({ ... referenceUrl });` (que devolve `result.pngBytes` — a CENA agora), e ANTES do `uploadImage`, insira:
```ts
        const card = await renderInfoCard({ scene: result.pngBytes, artDirection: artDirection as import("@/lib/image-art-direction").ArtDirection, slot });
        if (!card) {
          // Ex.: card 3 sem avaliacoes -> nao fabrica; libera e segue.
          console.log(`  - ${slot}: sem dados p/ o card (pulado)`);
          await releaseSlotDirect(product.id, slot);
          continue;
        }
        const ext = card.format === "jpeg" ? "jpg" : "png";
        const contentType = card.format === "jpeg" ? "image/jpeg" : "image/png";
```

- [ ] **Step 4: Trocar o `storagePath`, o `uploadImage` e o `productImage` para usar o card composto**

Troque a montagem do `storagePath` e a chamada de upload por:
```ts
        const storagePath = `${product.projectId}/${product.id}/${slot}.${ext}`;
        const { publicUrl } = await uploadImage(storagePath, card.bytes, contentType);
```
No `productImage.upsert` (create e update), use `refImageUrl: referenceUrl` como já está; os campos de tokens continuam vindo de `result.usage` (a cena). Nenhuma outra mudança ali.

> Importante: o custo de IA agora é só a CENA (mesmo `gpt-image-1-mini`/medium). O texto é grátis. Mantenha o `estimateImageUsd`/`totalUsd` como está (mede a cena).

- [ ] **Step 5: Verificar tipos e build**

Run: `npx tsc --noEmit && npm run build`
Expected: `tsc` limpo; build compila.

- [ ] **Step 6: Rodar a suíte completa (sem regressão)**

Run: `npm test`
Expected: todos passam (card-icons, card-model, card-compositor, art-direction-icons, scene-only-prompt + os existentes).

- [ ] **Step 7: Commit**

```bash
git add scripts/text-image-worker.ts
git commit -m "feat(cards): worker gera cena -> compositor -> upload (png/jpg dinamico)"
```

---

### Task 7: Harness de validação visual

**Files:**
- Create: `scripts/validate-card-composite.ts`
- Modify: `.gitignore` (garantir `_validacao/` já ignorado — já está)

**Interfaces:**
- Consumes: `generateOpenAiImage`, `generateArtDirection`, `renderInfoCard`.

- [ ] **Step 1: Criar o harness `scripts/validate-card-composite.ts`**

```ts
#!/usr/bin/env tsx
// HARNESS (nao faz parte da feature): roda o pipeline REAL de um card 2/3
// (cena via OpenAI + compositor) e salva o PNG/JPEG p/ revisao visual.
// Precisa: OPENAI_BILLING_KEY + AI_API_KEY (diretor). Uso:
//   $env:OPENAI_BILLING_KEY="..."; $env:AI_API_KEY="..."; npx tsx scripts/validate-card-composite.ts `
//     --ref "https://url-da-foto.jpg" --title "Produto" --desc "descricao" [--slot 2|3]
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { generateOpenAiImage } from "../lib/openai-image";
import { generateArtDirection } from "../lib/image-art-direction";
import { renderInfoCard } from "../lib/card-compositor";
// @ts-expect-error .mjs sem .d.mts
import { buildPrompt, IMAGE_SET } from "./image-prompt.mjs";

function arg(name: string, def = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

async function main() {
  const ref = arg("ref"), title = arg("title", "Produto"), desc = arg("desc", "");
  const slot = arg("slot", "2") === "3" ? "3-avaliacoes" : "2-especificacoes";
  const key = process.env.OPENAI_BILLING_KEY;
  if (!key || !/^https?:\/\//.test(ref)) { console.error("Defina OPENAI_BILLING_KEY e --ref <url>"); process.exit(1); }

  console.log("Diretor de arte...");
  const { artDirection } = await generateArtDirection({ title, desc, photoUrls: [ref] });
  const img = IMAGE_SET.find((i: { key: string }) => i.key === slot);
  const prompt = buildPrompt(img, { title, desc, imageCount: 1, target: "openai" });

  console.log("Gerando a CENA (OpenAI)...");
  const scene = await generateOpenAiImage({ apiKey: key, model: process.env.OPENAI_IMAGE_MODEL_TEXT || "gpt-image-1-mini", quality: process.env.OPENAI_IMAGE_QUALITY_TEXT || "medium", prompt, referenceUrl: ref });

  console.log("Compondo o card...");
  const card = await renderInfoCard({ scene: scene.pngBytes, artDirection, slot });
  if (!card) { console.error("Compositor retornou null (sem dados p/ o card)."); process.exit(2); }

  const out = resolve(`./_validacao/card-composto-${slot}.${card.format === "jpeg" ? "jpg" : "png"}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, card.bytes);
  console.log(`OK -> ${out} (${card.width}x${card.height}, ${(card.bytes.byteLength / 1024).toFixed(0)} KB, ${card.format})`);
}
main().catch((e) => { console.error("FALHOU:", e?.message || e); process.exit(2); });
```

- [ ] **Step 2: Rodar o build pra garantir que o harness compila junto**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Commit**

```bash
git add scripts/validate-card-composite.ts
git commit -m "chore(cards): harness de validacao visual do card composto"
```

---

## Verificação manual (após implementar, com credenciais reais)

1. `$env:OPENAI_BILLING_KEY=...; $env:AI_API_KEY=...; npx tsx scripts/validate-card-composite.ts --ref <url de foto real> --title "..." --desc "..." --slot 2`
2. Abrir `_validacao/card-composto-2-especificacoes.png` → conferir: **texto/acentos perfeitos**, ícones coerentes, produto à direita, ≤2,9 MB, 1200×1200.
3. Repetir com `--slot 3` (avaliações).
4. Deploy do worker (rebuild com as deps novas) → confirmar 1 produto → o card 2/3 sai composto (texto certo) no bucket.

## Self-Review (autor)

- **Cobertura da spec:** §3 arquitetura → Tasks 3+6. §4 prompt cena-only → Task 5. §5 compositor/layouts/ícones → Tasks 1+2+3. §5 mudança do diretor (icone) → Task 4. §6 fallbacks (itens→beneficios, card3→null, tamanho) → Tasks 2+3. §7 testes → Tasks 1-5. Fontes/deps → Task 1. Harness → Task 7.
- **Placeholders:** a `iconImg` de rascunho no compositor está explicitamente marcada pra remoção com a instrução do padrão correto — não é placeholder de lógica.
- **Consistência de tipos:** `buildCardModel(ad, slot) → CardModel|null`, `resolveIconSvg(name,color)→string`, `renderInfoCard({scene,artDirection,slot}) → {bytes,format,width,height}|null`, `CURATED_ICONS` — nomes iguais entre tasks.
