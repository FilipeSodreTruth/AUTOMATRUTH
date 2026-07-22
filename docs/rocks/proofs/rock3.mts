// Prova ROCK-3 — Moldura e login: AppShell + login + morte do GridBackdrop.
// Roda da raiz do repo: npx tsx docs/rocks/proofs/rock3.mts
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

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
function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    const s = statSync(p);
    if (s.isDirectory()) yield* walk(p);
    else if (p.endsWith(".tsx")) yield p;
  }
}

const shell = strip(readFileSync("components/AppShell.tsx", "utf8"));
const login = strip(readFileSync("app/login/page.tsx", "utf8"));

// AppShell — sidebar tokenizada (segue o tema), item ativo pill, accent proprio, logos por tema
must("components/AppShell.tsx", shell, /--sidebar-bg/, "sidebar tokenizada");
must("components/AppShell.tsx", shell, /--sidebar-accent/, "texto ativo em var(--sidebar-accent)");
must("components/AppShell.tsx", shell, /logo-truth-preta\.png/, "logo preta (modo claro)");
must("components/AppShell.tsx", shell, /logo-truth-branca\.png/, "logo branca (modo escuro)");
// O pill tem que estar no item ativo: rounded-full a ate 300 chars de --sidebar-item-active
let pillNoAtivo = false;
for (let i = shell.indexOf("--sidebar-item-active"); i !== -1; i = shell.indexOf("--sidebar-item-active", i + 1)) {
  if (/rounded-full/.test(shell.slice(Math.max(0, i - 300), i + 300))) { pillNoAtivo = true; break; }
}
if (!pillNoAtivo) fails.push("components/AppShell.tsx: FALTA rounded-full junto de --sidebar-item-active (item ativo pill)");
mustNot("components/AppShell.tsx", shell, /var\(--glow\)|var\(--neon\)|var\(--accent\)/, "accent errado na moldura (use --sidebar-accent)");
mustNot("components/AppShell.tsx", shell, /hud-pulse|hud-scan/, "classe HUD");
mustNot("components/AppShell.tsx", shell, /font-mono/, "tipografia mono HUD");

// Login — cartao editorial sem halo; TODO h1 em serif
const h1s = login.match(/<h1[\s\S]*?>/g) ?? [];
if (h1s.length === 0) fails.push("app/login/page.tsx: FALTA <h1> (titulo do login)");
h1s.forEach((tag, k) => {
  if (!/font-serif/.test(tag)) fails.push(`app/login/page.tsx: <h1> #${k + 1} sem font-serif`);
});
mustNot("app/login/page.tsx", login, /GridBackdrop/, "GridBackdrop");
mustNot("app/login/page.tsx", login, /radial-gradient/, "halo radial Mission Control");
mustNot("app/login/page.tsx", login, /hud-pulse|hud-scan|var\(--glow\)/, "artefato HUD");

// GridBackdrop morto no repo inteiro (unico consumidor era o login)
for (const dir of ["app", "components"]) {
  for (const file of walk(dir)) {
    strip(readFileSync(file, "utf8")).split("\n").forEach((line, i) => {
      if (/GridBackdrop/.test(line)) fails.push(`${file}:${i + 1}: RESTO GridBackdrop -> ${line.trim().slice(0, 80)}`);
    });
  }
}

if (fails.length) {
  console.error(`ROCK-3 NOT DONE — ${fails.length} falha(s):`);
  for (const f of fails) console.error("  " + f);
  process.exit(1);
}
console.log("ROCK-3 prova verde.");
