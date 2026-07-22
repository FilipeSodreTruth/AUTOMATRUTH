// Prova ROCK-1 — Fundacao: tokens editorial, fontes, motion.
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

// Tema claro — papel + verde recalibrado por contraste
must("app/globals.css[light]", lightBlock, /--bg:\s*#faf8f4/i, "fundo papel claro #faf8f4");
must("app/globals.css[light]", lightBlock, /--panel:\s*#ffffff/i, "panel claro #ffffff");
must("app/globals.css[light]", lightBlock, /--panel-inset:\s*#f1ede4/i, "panel-inset claro #f1ede4");
must("app/globals.css[light]", lightBlock, /--line:\s*#e7e1d2/i, "line clara #e7e1d2");
must("app/globals.css[light]", lightBlock, /--ink:\s*#14120f/i, "ink clara #14120f");
must("app/globals.css[light]", lightBlock, /--overlay:\s*rgba\(20,\s*18,\s*15,\s*\.55\)/, "overlay claro rgba(20,18,15,.55)");
must("app/globals.css[light]", lightBlock, /--line-neutral:\s*#d9d2c2/i, "line-neutral clara #d9d2c2");
must("app/globals.css[light]", lightBlock, /--muted:\s*#6f6a5e/i, "muted claro #6f6a5e");
must("app/globals.css[light]", lightBlock, /--accent-strong:\s*#116734/i, "accent-strong claro #116734");
must("app/globals.css[light]", lightBlock, /--accent-rgb:\s*21 128 61/, "accent-rgb claro");
must("app/globals.css[light]", lightBlock, /--ok:\s*#2f7d3f/i, "ok claro #2f7d3f");
must("app/globals.css[light]", lightBlock, /--warn:\s*#9a5a1e/i, "warn claro #9a5a1e");
must("app/globals.css[light]", lightBlock, /--info:\s*#17637b/i, "info claro #17637b");
must("app/globals.css[light]", lightBlock, /--danger:\s*#c23636/i, "danger claro #c23636");
must("app/globals.css[light]", lightBlock, /--danger-solid:\s*#c23636/i, "danger-solid claro");
must("app/globals.css[light]", lightBlock, /--shadow-soft:\s*0 2px 10px rgba\(60,\s*50,\s*35,\s*\.07\)/, "shadow-soft clara");
must("app/globals.css[light]", lightBlock, /--shadow-lift:\s*0 8px 24px rgba\(60,\s*50,\s*35,\s*\.1\)/, "shadow-lift clara");
must("app/globals.css[light]", lightBlock, /--accent-ink:\s*#ffffff/i, "accent-ink claro #ffffff (nao herdar o escuro)");
must("app/globals.css[light]", lightBlock, /--accent:\s*#15803d/i, "accent claro #15803d");
must("app/globals.css[light]", lightBlock, /--green-text:\s*#0e6b33/i, "green-text claro #0e6b33 (separado do accent)");
must("app/globals.css[light]", lightBlock, /--muted:\s*#6f6a5e/i, "muted claro #6f6a5e");
must("app/globals.css[light]", lightBlock, /--accent-grad:\s*linear-gradient\(90deg,\s*#166534,\s*#15803d\)/i, "gradiente claro #166534->#15803d");
// Tema escuro — papel escuro + verde claro
must("app/globals.css[dark]", darkPart, /--bg:\s*#161310/i, "fundo papel escuro #161310");
must("app/globals.css[dark]", darkPart, /--panel:\s*#1f1b16/i, "panel escuro #1f1b16");
must("app/globals.css[dark]", darkPart, /--panel-inset:\s*#2a241d/i, "panel-inset escuro #2a241d");
must("app/globals.css[dark]", darkPart, /--accent:\s*#59cf8a/i, "accent escuro #59cf8a");
must("app/globals.css[dark]", darkPart, /--accent-ink:\s*#0b2415/i, "accent-ink escuro #0b2415");
must("app/globals.css[dark]", darkPart, /--overlay:\s*rgba\(0,\s*0,\s*0,\s*\.6\)/, "overlay escuro rgba(0,0,0,.6)");
must("app/globals.css[dark]", darkPart, /--line:\s*#383128/i, "line escura #383128");
must("app/globals.css[dark]", darkPart, /--line-neutral:\s*#4a4234/i, "line-neutral escura #4a4234");
must("app/globals.css[dark]", darkPart, /--ink:\s*#f5f1e8/i, "ink escura #f5f1e8");
must("app/globals.css[dark]", darkPart, /--muted:\s*#97907f/i, "muted escuro #97907f");
must("app/globals.css[dark]", darkPart, /--accent-strong:\s*#79dba0/i, "accent-strong escuro #79dba0");
must("app/globals.css[dark]", darkPart, /--accent-rgb:\s*89 207 138/, "accent-rgb escuro");
must("app/globals.css[dark]", darkPart, /--accent-grad:\s*linear-gradient\(90deg,\s*#59cf8a,\s*#83dfa8\)/i, "gradiente escuro #59cf8a->#83dfa8");
must("app/globals.css[dark]", darkPart, /--green-text:\s*#59cf8a/i, "green-text escuro #59cf8a");
must("app/globals.css[dark]", darkPart, /--ok:\s*#8fd19a/i, "ok escuro #8fd19a");
must("app/globals.css[dark]", darkPart, /--warn:\s*#e3b577/i, "warn escuro #e3b577");
must("app/globals.css[dark]", darkPart, /--info:\s*#7cc7de/i, "info escuro #7cc7de");
must("app/globals.css[dark]", darkPart, /--danger:\s*#ef8f8a/i, "danger escuro #ef8f8a");
must("app/globals.css[dark]", darkPart, /--danger-solid:\s*#a33a33/i, "danger-solid escuro #a33a33");
must("app/globals.css[dark]", darkPart, /--shadow-soft:\s*0 2px 10px rgba\(0,\s*0,\s*0,\s*\.3\)/, "shadow-soft escura");
must("app/globals.css[dark]", darkPart, /--shadow-lift:\s*0 8px 24px rgba\(0,\s*0,\s*0,\s*\.38\)/, "shadow-lift escura");
must("app/globals.css", globals, /--danger-ink:\s*#ffffff/i, "danger-ink #ffffff");
must("app/globals.css", globals, /--sidebar-bg:\s*#14110d/i, "sidebar-bg #14110d");
must("app/globals.css", globals, /--sidebar-text:\s*#d8d1c2/i, "sidebar-text #d8d1c2");
must("app/globals.css", globals, /--sidebar-muted:\s*#97907f/i, "sidebar-muted #97907f");
must("app/globals.css", globals, /--sidebar-item-active:\s*rgb\(89 207 138 \/ \.12\)/, "sidebar-item-active");
must("app/globals.css", globals, /focus-ring[\s\S]{0,200}?var\(--accent\)/, ".focus-ring com cor var(--accent)");

// Estrutura comum
must("app/globals.css", globals, /--panel-inset:/, "--panel-inset");
must("app/globals.css", globals, /--shadow-soft:/, "--shadow-soft");
must("app/globals.css", globals, /--shadow-lift:/, "--shadow-lift");
must("app/globals.css", globals, /--neon:\s*var\(--accent\)/, "alias --neon: var(--accent)");
must("app/globals.css", globals, /--sidebar-accent:\s*#59cf8a/i, "--sidebar-accent constante #59cf8a");
must("app/globals.css", globals, /--font-family:\s*var\(--font-sans\)/, "--font-family: var(--font-sans) (corpo em Inter)");
for (const m of globals.matchAll(/--glow:\s*([^;]+);/g)) {
  if (m[1].trim() !== "none") fails.push(`app/globals.css: --glow deve ser none, achou "${m[1].trim()}"`);
}

// Mission Control morto
mustNot("app/globals.css", globals, /#31df48/i, "neon #31DF48");
mustNot("app/globals.css", globals, /#050607|#0b0f0d|#F5F7F4|#1c241e|#DDE7DD/i, "fundo/painel/linha HUD antigo");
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
