// Prova ROCK-2 — Primitivas: ui.tsx, hud/index.tsx, Badges, ThemeToggle.
// Roda da raiz do repo: npx tsx docs/rocks/proofs/rock2.mts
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
// Fatia do arquivo entre a declaracao do simbolo e a proxima declaracao exportada.
const slice = (src: string, name: string) => {
  const i = src.search(new RegExp(`(export\\s+)?(function|const)\\s+${name}\\b`));
  if (i === -1) return "";
  const j = src.slice(i + 10).search(/export\s+(function|const)\s/);
  return j === -1 ? src.slice(i) : src.slice(i, i + 10 + j);
};

const ui = strip(readFileSync("components/ui.tsx", "utf8"));
const hud = strip(readFileSync("components/hud/index.tsx", "utf8"));
const badges = strip(readFileSync("components/Badges.tsx", "utf8"));
const toggle = strip(readFileSync("components/ThemeToggle.tsx", "utf8"));

// ui.tsx — botoes pill editoriais, verificados por alvo (nao pelo arquivo inteiro)
if (!/primary[\s\S]{0,400}?(--accent-grad)|(--accent-grad)[\s\S]{0,400}?primary/.test(ui)) {
  fails.push("components/ui.tsx: FALTA var(--accent-grad) na variante primary do Button");
}
must("components/ui.tsx", ui, /--accent-ink/, "texto do primary em var(--accent-ink)");
const btn = slice(ui, "Button");
must("components/ui.tsx[Button]", btn || ui, /rounded-full/, "Button pill (rounded-full)");
const card = slice(ui, "Card");
must("components/ui.tsx[Card]", card, /rounded-(card|\[18px\])/, "Card raio 18px");
must("components/ui.tsx[Card]", card, /var\(--shadow-soft\)|shadow-soft/, "Card com sombra suave");
if (!/secondary[\s\S]{0,400}?border/.test(ui)) {
  fails.push("components/ui.tsx: FALTA secondary outline (border) perto da variante secondary");
}
for (const ctl of ["Input", "Textarea", "Select"]) {
  const s = slice(ui, ctl);
  must(`components/ui.tsx[${ctl}]`, s, /var\(--line-neutral\)/, `${ctl} com borda var(--line-neutral)`);
  must(`components/ui.tsx[${ctl}]`, s, /1\.5px/, `${ctl} com borda 1,5px`);
  must(`components/ui.tsx[${ctl}]`, s, /focus-ring|focus:[^"'`]*var\(--accent\)/, `${ctl} com foco accent`);
}
if (!/danger[\s\S]{0,300}?var\(--danger-solid\)|var\(--danger-solid\)[\s\S]{0,300}?danger/.test(ui)) {
  fails.push("components/ui.tsx: FALTA var(--danger-solid) na variante danger");
}
if (!/danger[\s\S]{0,300}?var\(--danger-ink\)|var\(--danger-ink\)[\s\S]{0,300}?danger/.test(ui)) {
  fails.push("components/ui.tsx: FALTA var(--danger-ink) no texto da variante danger");
}
mustNot("components/ui.tsx", ui, /color-mix\([^)]*\)[^\n]*black|black[^\n]*color-mix/, "color-mix com black");
mustNot("components/ui.tsx", ui, /var\(--neon\)|var\(--glow\)/, "token HUD em ui.tsx");

// hud/index.tsx — primitivas editoriais, API preservada (tsc cobre a API)
mustNot("components/hud/index.tsx", hud, /◢/, "prefixo do Kicker");
mustNot("components/hud/index.tsx", hud, /var\(--glow\)|var\(--neon\)/, "token HUD");
mustNot("components/hud/index.tsx", hud, /font-mono/, "tipografia mono HUD");
mustNot("components/hud/index.tsx", hud, /textShadow/, "textShadow de glow");
must("components/hud/index.tsx", slice(hud, "StatTile"), /tabular-nums/, "StatTile valor em Inter tabular (registro product: sem display font em dado)");
must("components/hud/index.tsx", slice(hud, "Panel"), /rounded-(card|\[18px\])/, "Panel raio 18px");
const chip = slice(hud, "Chip");
must("components/hud/index.tsx", chip, /color-mix/, "Chip via color-mix");
must("components/hud/index.tsx", chip, /text-(\[1[1-9]px\]|xs|sm)/, "Chip corpo >= 11px");
must("components/hud/index.tsx", slice(hud, "Sparkline"), /var\(--accent\)/, "Sparkline em accent");
must("components/hud/index.tsx", slice(hud, "LaneBar"), /var\(--accent\)/, "LaneBar em accent");

// Badges.tsx — sem cor tailwind direta (comentarios ja removidos)
const twColor =
  /\b(?:bg|text|border|ring|divide|from|to|via)-(?:gray|zinc|slate|neutral|stone|green|emerald|lime|red|rose|amber|yellow|blue|sky|cyan|indigo|violet|purple|orange|teal|fuchsia|pink)-\d{2,3}\b|\b(?:bg|text|border)-(?:white|black)\b/;
mustNot("components/Badges.tsx", badges, twColor, "cor tailwind direta");

// ThemeToggle — sem tokens HUD
mustNot("components/ThemeToggle.tsx", toggle, /var\(--neon\)|var\(--glow\)/, "token HUD");

if (fails.length) {
  console.error(`ROCK-2 NOT DONE — ${fails.length} falha(s):`);
  for (const f of fails) console.error("  " + f);
  process.exit(1);
}
console.log("ROCK-2 prova verde.");
