// Prova ROCK-1 — Fundacao: tokens, fontes, motion.
// Atualizada em 2026-07-22 (iteracao pos-entrega, pedido do dono): paleta neutra
// cinza/preto com accent verde vivo; sidebar segue o tema; logos por tema.
// Roda da raiz do repo: npx tsx docs/rocks/proofs/rock1.mts
import { readFileSync } from "node:fs";

const fails: string[] = [];
const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const must = (file: string, content: string, re: RegExp, desc: string) => {
  if (!re.test(content)) fails.push(`${file}: FALTA ${desc}`);
};
const mustNot = (file: string, content: string, re: RegExp, desc: string) => {
  content.split("\n").forEach((line, i) => {
    if (re.test(line)) fails.push(`${file}:${i + 1}: RESTO ${desc} -> ${line.trim().slice(0, 80)}`);
  });
};

const globals = strip(readFileSync("app/globals.css", "utf8"));
const layout = strip(readFileSync("app/layout.tsx", "utf8"));
const tw = strip(readFileSync("tailwind.config.ts", "utf8"));

// Blocos por tema: claro = bloco [data-theme="light"]; escuro = o resto.
const li = globals.indexOf('[data-theme="light"]');
if (li === -1) fails.push('app/globals.css: FALTA bloco [data-theme="light"]');
const lightBlock = li === -1 ? "" : globals.slice(li, globals.indexOf("}", li) + 1);
const darkPart = li === -1 ? globals : globals.slice(0, li) + globals.slice(globals.indexOf("}", li) + 1);

// Tema claro — neutro com verde vivo
must("app/globals.css[light]", lightBlock, /--bg:\s*#f7f7f8/i, "fundo claro neutro #f7f7f8");
must("app/globals.css[light]", lightBlock, /--panel:\s*#ffffff/i, "panel claro #ffffff");
must("app/globals.css[light]", lightBlock, /--panel-inset:\s*#f0f0f2/i, "panel-inset claro #f0f0f2");
must("app/globals.css[light]", lightBlock, /--line:\s*#e4e4e7/i, "line clara #e4e4e7");
must("app/globals.css[light]", lightBlock, /--line-neutral:\s*#d4d4d8/i, "line-neutral clara #d4d4d8");
must("app/globals.css[light]", lightBlock, /--ink:\s*#09090b/i, "ink clara #09090b");
must("app/globals.css[light]", lightBlock, /--muted:\s*#52525b/i, "muted claro #52525b");
must("app/globals.css[light]", lightBlock, /--accent:\s*#15803d/i, "accent claro #15803d");
must("app/globals.css[light]", lightBlock, /--accent-strong:\s*#116734/i, "accent-strong claro #116734");
must("app/globals.css[light]", lightBlock, /--accent-ink:\s*#ffffff/i, "accent-ink claro #ffffff");
must("app/globals.css[light]", lightBlock, /--accent-rgb:\s*21 128 61/, "accent-rgb claro");
must("app/globals.css[light]", lightBlock, /--accent-grad:\s*linear-gradient\(90deg,\s*#166534,\s*#15803d\)/i, "gradiente claro #166534->#15803d");
must("app/globals.css[light]", lightBlock, /--green-text:\s*#15803d/i, "green-text claro #15803d");
must("app/globals.css[light]", lightBlock, /--ok:\s*#15803d/i, "ok claro #15803d");
must("app/globals.css[light]", lightBlock, /--warn:\s*#b45309/i, "warn claro #b45309");
must("app/globals.css[light]", lightBlock, /--info:\s*#0e7490/i, "info claro #0e7490");
must("app/globals.css[light]", lightBlock, /--danger:\s*#b91c1c/i, "danger claro #b91c1c");
must("app/globals.css[light]", lightBlock, /--danger-solid:\s*#b91c1c/i, "danger-solid claro");
must("app/globals.css[light]", lightBlock, /--overlay:\s*rgba\(9,\s*9,\s*11,\s*\.5\)/, "overlay claro");
must("app/globals.css[light]", lightBlock, /--shadow-soft:\s*0 2px 10px rgba\(0,\s*0,\s*0,\s*\.06\)/, "shadow-soft clara");
must("app/globals.css[light]", lightBlock, /--shadow-lift:\s*0 8px 24px rgba\(0,\s*0,\s*0,\s*\.1\)/, "shadow-lift clara");
must("app/globals.css[light]", lightBlock, /--sidebar-bg:\s*#ffffff/i, "sidebar clara #ffffff (segue o tema)");
must("app/globals.css[light]", lightBlock, /--sidebar-text:\s*#18181b/i, "sidebar-text claro #18181b");
must("app/globals.css[light]", lightBlock, /--sidebar-accent:\s*#15803d/i, "sidebar-accent claro #15803d");

// Tema escuro — preto neutro com verde vivo
must("app/globals.css[dark]", darkPart, /--bg:\s*#0a0a0b/i, "fundo escuro neutro #0a0a0b");
must("app/globals.css[dark]", darkPart, /--panel:\s*#131316/i, "panel escuro #131316");
must("app/globals.css[dark]", darkPart, /--panel-inset:\s*#1b1b1f/i, "panel-inset escuro #1b1b1f");
must("app/globals.css[dark]", darkPart, /--line:\s*#26262b/i, "line escura #26262b");
must("app/globals.css[dark]", darkPart, /--line-neutral:\s*#35353c/i, "line-neutral escura #35353c");
must("app/globals.css[dark]", darkPart, /--ink:\s*#f4f4f5/i, "ink escura #f4f4f5");
must("app/globals.css[dark]", darkPart, /--muted:\s*#9ca3af/i, "muted escuro #9ca3af");
must("app/globals.css[dark]", darkPart, /--accent:\s*#4ade80/i, "accent escuro #4ade80");
must("app/globals.css[dark]", darkPart, /--accent-strong:\s*#86efac/i, "accent-strong escuro #86efac");
must("app/globals.css[dark]", darkPart, /--accent-ink:\s*#052e16/i, "accent-ink escuro #052e16");
must("app/globals.css[dark]", darkPart, /--accent-rgb:\s*74 222 128/, "accent-rgb escuro");
must("app/globals.css[dark]", darkPart, /--accent-grad:\s*linear-gradient\(90deg,\s*#4ade80,\s*#86efac\)/i, "gradiente escuro #4ade80->#86efac");
must("app/globals.css[dark]", darkPart, /--green-text:\s*#4ade80/i, "green-text escuro #4ade80");
must("app/globals.css[dark]", darkPart, /--ok:\s*#34d399/i, "ok escuro #34d399");
must("app/globals.css[dark]", darkPart, /--warn:\s*#fbbf24/i, "warn escuro #fbbf24");
must("app/globals.css[dark]", darkPart, /--info:\s*#38bdf8/i, "info escuro #38bdf8");
must("app/globals.css[dark]", darkPart, /--danger:\s*#f87171/i, "danger escuro #f87171");
must("app/globals.css[dark]", darkPart, /--danger-solid:\s*#b91c1c/i, "danger-solid escuro #b91c1c");
must("app/globals.css[dark]", darkPart, /--overlay:\s*rgba\(0,\s*0,\s*0,\s*\.65\)/, "overlay escuro");
must("app/globals.css[dark]", darkPart, /--shadow-soft:\s*0 2px 10px rgba\(0,\s*0,\s*0,\s*\.4\)/, "shadow-soft escura");
must("app/globals.css[dark]", darkPart, /--shadow-lift:\s*0 8px 24px rgba\(0,\s*0,\s*0,\s*\.5\)/, "shadow-lift escura");
must("app/globals.css[dark]", darkPart, /--sidebar-bg:\s*#0e0e10/i, "sidebar escura #0e0e10");
must("app/globals.css[dark]", darkPart, /--sidebar-text:\s*#d4d4d8/i, "sidebar-text escuro #d4d4d8");
must("app/globals.css[dark]", darkPart, /--sidebar-accent:\s*#4ade80/i, "sidebar-accent escuro #4ade80");

// Estrutura comum
must("app/globals.css", globals, /--neon:\s*var\(--accent\)/, "alias --neon: var(--accent)");
must("app/globals.css", globals, /--danger-ink:\s*#ffffff/i, "danger-ink #ffffff");
must("app/globals.css", globals, /--font-family:\s*var\(--font-sans\)/, "--font-family: var(--font-sans) (corpo em Inter)");
must("app/globals.css", globals, /focus-ring[\s\S]{0,200}?var\(--accent\)/, ".focus-ring com cor var(--accent)");
must("app/globals.css", globals, /\.logo-dark\s*\{\s*display:\s*none/, "classes .logo-* de troca de logo por tema");
must("app/globals.css[light]", lightBlock, /color-scheme:\s*light/, "color-scheme light (controles nativos no tema)");
must("app/globals.css[dark]", darkPart, /color-scheme:\s*dark/, "color-scheme dark (controles nativos no tema)");
must("app/globals.css", globals, /accent-color:\s*var\(--accent\)/, "accent-color nos checkbox/radio nativos");
must("app/globals.css", globals, /\[data-theme="dark"\]\s*\.logo-light\s*\{\s*display:\s*none/, "logo-light escondida no escuro");
for (const m of globals.matchAll(/--glow:\s*([^;]+);/g)) {
  if (m[1].trim() !== "none") fails.push(`app/globals.css: --glow deve ser none, achou "${m[1].trim()}"`);
}

// Mission Control e paleta papel mortos
mustNot("app/globals.css", globals, /#31df48/i, "neon #31DF48");
mustNot("app/globals.css", globals, /#050607|#0b0f0d|#F5F7F4|#1c241e|#DDE7DD/i, "fundo/painel/linha HUD antigo");
mustNot("app/globals.css", globals, /#faf8f4|#161310|#1f1b16|#14110d|#d8d1c2/i, "paleta papel quente (opaca) antiga");
mustNot("app/globals.css", globals, /@keyframes hudPulse|@keyframes hudScan/, "keyframe HUD");
mustNot("app/globals.css", globals, /\.hud-pulse|\.hud-scan/, "classe HUD orfa");
mustNot("app/globals.css", globals, /dm-sans|DM Sans/i, "DM Sans");

// layout.tsx — fontes editoriais
must("app/layout.tsx", layout, /Instrument_Serif/, "Instrument_Serif via next/font");
must("app/layout.tsx", layout, /\bInter\b/, "Inter via next/font");
must("app/layout.tsx", layout, /--font-sans/, "variavel --font-sans");
must("app/layout.tsx", layout, /--font-serif/, "variavel --font-serif");
mustNot("app/layout.tsx", layout, /DM_Sans|JetBrains_Mono/, "fonte HUD");

// tailwind.config.ts — serif, raios, sombras tokenizadas
must("tailwind.config.ts", tw, /--font-serif/, "fontFamily serif -> var(--font-serif)");
must("tailwind.config.ts", tw, /card:\s*"18px"/, "borderRadius card 18px");
must("tailwind.config.ts", tw, /control:\s*"14px"/, "borderRadius control 14px");
must("tailwind.config.ts", tw, /soft:\s*"var\(--shadow-soft\)"/, "boxShadow soft tokenizada");
must("tailwind.config.ts", tw, /var\(--shadow-lift\)/, "boxShadow lift tokenizada");
mustNot("tailwind.config.ts", tw, /dm-sans|DM Sans/i, "DM Sans");

if (fails.length) {
  console.error(`ROCK-1 NOT DONE — ${fails.length} falha(s):`);
  for (const f of fails) console.error("  " + f);
  process.exit(1);
}
console.log("ROCK-1 prova verde.");
