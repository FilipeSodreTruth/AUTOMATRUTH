// Executado dentro do runtime isolado e da imagem Docker; nunca usa produção.
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const root = process.cwd();
const requireRuntime = createRequire(resolve(root, "package.json"));
for (const file of [
  "server.js",
  "assets/fonts/inter-regular.woff", "assets/fonts/inter-bold.woff",
  "assets/icons/circle-check.svg",
  "scripts/codex-image-robot.mjs", "scripts/codex-image-lib.mjs",
  "scripts/image-prompt.mjs", "scripts/modelos-json.md",
  "scripts/base-conhecimento-resumo.md", "scripts/arquivo-6-copy-visual.md",
  "scripts/instalar-robo-mac.sh",
  "scripts/robo-fotos-launcher.command",
  "tools/ml-pricing-extension/manifest.json",
  "tools/ml-pricing-extension/background.js",
  "tools/ml-pricing-extension/content.js",
  "tools/ml-pricing-extension/README.md",
]) {
  assert(await access(resolve(root, file)).then(() => true, () => false), `Arquivo de runtime ausente: ${file}`);
}
const { Prisma } = requireRuntime("@prisma/client");
assert(Prisma.dmmf.datamodel.models.some(model => model.name === "ProductReview"), "Prisma Client não foi gerado");
const sharp = requireRuntime("sharp");
// O handler compilado do Next importa Satori como ESM.
const { default: satori } = await import("satori");
const svg = await satori({ type: "div", props: { children: "Teste", style: { color: "black", background: "white" } } }, {
  width: 128, height: 128,
  fonts: [{ name: "Inter", data: await readFile(resolve(root, "assets/fonts/inter-regular.woff")), weight: 400, style: "normal" }],
});
const { Resvg } = requireRuntime("@resvg/resvg-js");
const png = new Resvg(svg).render().asPng();
const metadata = await sharp(png).metadata();
assert.equal(metadata.width, 128);
assert.equal(metadata.height, 128);

const origin = process.env.SMOKE_BASE_URL ?? "http://127.0.0.1:3000";
let health;
for (let attempt = 0; attempt < 30; attempt++) {
  try {
    health = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(2000) });
    if (health.ok) break;
  } catch { /* aguardando boot, com limite de tempo */ }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
assert(health?.ok, "Health não respondeu após o boot");
assert.deepEqual(await health.json(), { ok: true });
const login = await fetch(`${origin}/login`, { signal: AbortSignal.timeout(10000) });
assert.equal(login.status, 200);
const html = await login.text();
assert(html.includes("AutomaTruth"), "Login não foi renderizado");
const scriptPath = html.match(/src="(\/_next\/static\/[^" ]+\.js)"/)?.[1];
assert(scriptPath, "Login sem bundle estático");
const bundle = await fetch(new URL(scriptPath, origin), { signal: AbortSignal.timeout(10000) });
assert.equal(bundle.status, 200, "Bundle do login ausente");
const logo = await fetch(`${origin}/logo-truth-branca.png`, { signal: AbortSignal.timeout(10000) });
assert.equal(logo.status, 200, "Arquivos de public ausentes");
assert.match(logo.headers.get("content-type") ?? "", /^image\//);
console.log("Smoke aprovado: health, login, estáticos, Prisma, binários nativos e arquivos de runtime.");
console.log(`Next BUILD_ID: ${(await readFile(resolve(root, ".next/BUILD_ID"), "utf8")).trim()}`);
