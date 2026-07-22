// Prova ROCK-6 — Varredura editorial das paginas + todo <h1> em serif + rede de seguranca.
// Roda da raiz do repo: npx tsx docs/rocks/proofs/rock6.mts
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    const s = statSync(p);
    if (s.isDirectory()) yield* walk(p);
    else if (p.endsWith(".tsx")) yield p;
  }
}
const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const fails: string[] = [];

// 1. Varredura das paginas: raios HUD, glow, mono (nenhuma pagina na allowlist de mono)
const raioHud = /\brounded-(?:md|lg)\b|rounded-\[(?:8|10|12|14)px\]/;
for (const file of walk("app")) {
  strip(readFileSync(file, "utf8")).split("\n").forEach((line, i) => {
    if (raioHud.test(line)) fails.push(`${file}:${i + 1}: raio HUD -> ${line.trim().slice(0, 90)}`);
    if (/var\(--glow\)/.test(line)) fails.push(`${file}:${i + 1}: glow -> ${line.trim().slice(0, 90)}`);
    if (/\bfont-mono\b/.test(line) && !/<code|<pre/.test(line))
      fails.push(`${file}:${i + 1}: mono em pagina -> ${line.trim().slice(0, 90)}`);
  });
}

// 1b. Alvos positivos: CTA do dashboard pill — via classe literal ou via LinkButton
// do design system (pill por construcao, com focus-ring)
if (!/rounded-full|<LinkButton/.test(strip(readFileSync("app/dashboard/page.tsx", "utf8"))))
  fails.push("app/dashboard/page.tsx: FALTA CTA pill (rounded-full ou LinkButton)");
if (!/tabular-nums/.test(strip(readFileSync("app/usage/page.tsx", "utf8"))))
  fails.push("app/usage/page.tsx: FALTA metricas em tabular-nums (padrao 10)");
if (!/<code|tabular-nums/.test(strip(readFileSync("app/products/[id]/page.tsx", "utf8"))))
  fails.push("app/products/[id]/page.tsx: FALTA SKU em <code>/tabular-nums (padrao 10)");

// 2. Todo <h1> das 17 paginas AppShell em font-serif (products tem dois ramos)
const paginas = [
  "app/dashboard/page.tsx",
  "app/projects/page.tsx",
  "app/projects/[id]/history/page.tsx",
  "app/products/page.tsx",
  "app/products/[id]/page.tsx",
  "app/import/page.tsx",
  "app/sourcing/page.tsx",
  "app/ranking/page.tsx",
  "app/precificacao/page.tsx",
  "app/precificacao/historico/page.tsx",
  "app/robo/page.tsx",
  "app/bling/page.tsx",
  "app/olist/page.tsx",
  "app/criar-apps/page.tsx",
  "app/usage/page.tsx",
  "app/settings/page.tsx",
  "app/ajuda/page.tsx"
];
for (const p of paginas) {
  const src = strip(readFileSync(p, "utf8"));
  const h1s = src.match(/<h1[\s\S]*?>/g) ?? [];
  if (h1s.length === 0) fails.push(`${p}: FALTA <h1> (titulo de pagina)`);
  h1s.forEach((tag, k) => {
    if (!/font-serif/.test(tag)) fails.push(`${p}: <h1> #${k + 1} sem font-serif -> ${tag.replace(/\s+/g, " ").slice(0, 90)}`);
  });
}

// 3. Rede de seguranca: zero resto de Mission Control em app/ e components/
for (const dir of ["app", "components"]) {
  for (const file of walk(dir)) {
    strip(readFileSync(file, "utf8")).split("\n").forEach((line, i) => {
      if (/hud-pulse|hud-scan|GridBackdrop|◢/.test(line))
        fails.push(`${file}:${i + 1}: resto HUD -> ${line.trim().slice(0, 90)}`);
    });
  }
}

if (fails.length) {
  console.error(`ROCK-6 NOT DONE — ${fails.length} falha(s):`);
  for (const f of fails) console.error("  " + f);
  process.exit(1);
}
console.log("ROCK-6 prova verde.");
