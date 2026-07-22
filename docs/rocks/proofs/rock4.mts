// Prova ROCK-4 — Zero cor fora do sistema de tokens em app/ e components/.
// Classes tailwind diretas, white/black fixo e literais hex/rgb(a) em style.
// Roda da raiz do repo: npx tsx docs/rocks/proofs/rock4.mts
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

const twColor =
  /\b(?:bg|text|border|ring|divide|from|to|via|outline|decoration|placeholder|caret|accent|shadow)-(?:gray|zinc|slate|neutral|stone|green|emerald|lime|red|rose|amber|yellow|blue|sky|cyan|indigo|violet|purple|orange|teal|fuchsia|pink)-\d{2,3}\b/;
const fixedBw = /\b(?:bg|text|border|ring|divide|from|to|via|outline|decoration|placeholder|caret|accent)-(?:white|black)\b/;
// Literais de cor em style/props: hex, rgb(), rgba(), hsl(), oklch() — inclusive fallback var(--x, #hex).
const literal = /#[0-9a-fA-F]{3}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{8}\b|\brgba?\(|\bhsla?\(|\boklch\(/;
// Cores nomeadas em style ({ color: "white" }). color-mix com white/black e checado
// por linha inteira (parenteses internos de var() enganam regex de um nivel so).
const named = /:\s*["'`](?:white|black)["'`]/;
const mixLine = (line: string) => /color-mix\(/.test(line) && /\b(?:white|black)\b/.test(line);
// Excecao unica: var(--overlay) e tokens — nada a permitir em literal; rgb(var(--accent-rgb)/x) usa var, nao rgb( literal?
// rgb(var(--accent-rgb) / .18) comeca com "rgb(" — permitido quando o conteudo e var(...).
const tokenRgb = /\brgba?\(\s*var\(/;

const fails: string[] = [];
for (const dir of ["app", "components"]) {
  for (const file of walk(dir)) {
    strip(readFileSync(file, "utf8")).split("\n").forEach((line, i) => {
      if (twColor.test(line)) fails.push(`${file}:${i + 1}: classe de cor direta -> ${line.trim().slice(0, 90)}`);
      if (fixedBw.test(line)) fails.push(`${file}:${i + 1}: white/black fixo -> ${line.trim().slice(0, 90)}`);
      if (literal.test(line) && !(tokenRgb.test(line) && !/#[0-9a-fA-F]{3}/.test(line) && !/\brgba?\(\s*\d/.test(line)))
        fails.push(`${file}:${i + 1}: literal de cor -> ${line.trim().slice(0, 90)}`);
      if (named.test(line)) fails.push(`${file}:${i + 1}: cor nomeada -> ${line.trim().slice(0, 90)}`);
      if (mixLine(line)) fails.push(`${file}:${i + 1}: color-mix com white/black -> ${line.trim().slice(0, 90)}`);
    });
  }
}

if (fails.length) {
  console.error(`ROCK-4 NOT DONE — ${fails.length} ocorrencia(s):`);
  for (const f of fails) console.error("  " + f);
  process.exit(1);
}
console.log("ROCK-4 prova verde.");
