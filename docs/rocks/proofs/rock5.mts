// Prova ROCK-5 — Varredura editorial dos componentes: raios HUD, glow, mono fora da allowlist.
// Roda da raiz do repo: npx tsx docs/rocks/proofs/rock5.mts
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

const raioHud = /\brounded-(?:md|lg)\b|rounded-\[(?:8|10|12|14)px\]/;
const glow = /var\(--glow\)/;
const mono = /\bfont-mono\b/;
const MONO_ALLOWLIST = new Set([
  join("components", "WebhookLogPanel.tsx"),
  join("components", "AuditLogPanel.tsx"),
  join("components", "SpreadsheetGrid.tsx")
]);

const fails: string[] = [];
for (const file of walk("components")) {
  strip(readFileSync(file, "utf8")).split("\n").forEach((line, i) => {
    if (raioHud.test(line)) fails.push(`${file}:${i + 1}: raio HUD -> ${line.trim().slice(0, 90)}`);
    if (glow.test(line)) fails.push(`${file}:${i + 1}: glow -> ${line.trim().slice(0, 90)}`);
    if (mono.test(line) && !MONO_ALLOWLIST.has(file) && !/<code|<pre/.test(line))
      fails.push(`${file}:${i + 1}: mono fora da allowlist -> ${line.trim().slice(0, 90)}`);
  });
}

// Alvos positivos — conversao semantica, ancorada no elemento certo (nao no arquivo)
const alvo = (file: string, re: RegExp, desc: string) => {
  if (!re.test(strip(readFileSync(file, "utf8")))) fails.push(`${file}: FALTA ${desc}`);
};
// Aba do ProductReviewTabs: rounded-full a ate 400 chars de aria-selected (padrao
// ARIA tablist; o marcador circular nao vale — nao tem aria-selected por perto).
const tabs = strip(readFileSync(join("components", "ProductReviewTabs.tsx"), "utf8"));
let tabPill = false;
for (let i = tabs.indexOf("aria-selected"); i !== -1; i = tabs.indexOf("aria-selected", i + 1)) {
  if (/rounded-full/.test(tabs.slice(i, i + 400))) { tabPill = true; break; }
}
if (!tabPill) fails.push("components/ProductReviewTabs.tsx: FALTA rounded-full na aba (ancora aria-selected)");
// Abas do ProjectHistory: rounded-full a ate 300 chars de cada setTab("
const hist = strip(readFileSync(join("components", "ProjectHistory.tsx"), "utf8"));
for (let i = hist.indexOf('setTab("'); i !== -1; i = hist.indexOf('setTab("', i + 1)) {
  if (!/rounded-full/.test(hist.slice(i, i + 300)))
    fails.push(`components/ProjectHistory.tsx: aba sem rounded-full (ancora setTab @${i})`);
}
alvo(join("components", "products", "ProductsWorklist.tsx"), /rounded-card/, "superficie de card (rounded-card)");
alvo(join("components", "products", "TextEditModal.tsx"), /rounded-card/, "modal como card (rounded-card)");
// Mono virou dado: alvos representativos do padrao 10
alvo(join("components", "ProductReviewTable.tsx"), /<code/, "SKU/GTIN em <code> (padrao 10)");
alvo(join("components", "MercadoLivreCandidateCard.tsx"), /tabular-nums/, "precos em tabular-nums (padrao 10)");
alvo(join("components", "PricingImportForm.tsx"), /tabular-nums/, "colunas numericas em tabular-nums (padrao 10)");

if (fails.length) {
  console.error(`ROCK-5 NOT DONE — ${fails.length} ocorrencia(s):`);
  for (const f of fails) console.error("  " + f);
  process.exit(1);
}
console.log("ROCK-5 prova verde.");
