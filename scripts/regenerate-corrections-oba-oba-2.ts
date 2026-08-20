// scripts/regenerate-corrections-oba-oba-2.ts
//
// Rodada pontual de CORRECAO de imagens especificas do projeto "Oba Oba
// Utilidades 2" (pedido do Filipe em 2026-08-10): uma lista fixa de
// SKU -> slot(s) a refazer, cada um com uma observacao opcional do que
// corrigir (ex.: "cuidado com maos invisiveis"). Diferente de
// watch-local-refs-and-generate.ts (que so preenche slot FALTANTE e roda em
// loop), este script FORCA a regeracao dos slots listados, injeta a
// observacao no prompt via `correction` (mesmo campo usado pela galeria de
// revisao quando o operador rejeita uma imagem) e roda uma vez so.
//
// Referencia de foto por SKU: procura primeiro na pasta de correcoes
// (fotos que o Filipe separou especificamente pra esta rodada), senao cai
// pra pasta de referencias original.
//
// Uso:
//   npx tsx scripts/regenerate-corrections-oba-oba-2.ts [--dry] [--only SKU1,SKU2]
import { existsSync, mkdirSync, readdirSync, copyFileSync } from "node:fs";
import { extname, join, basename } from "node:path";
// @ts-expect-error - lib JS sem .d.ts (mesmo padrao de watch-local-refs-and-generate.ts)
import { buildPrompt, IMAGE_SET, runCodexImage } from "./codex-image-lib.mjs";
import { prisma } from "../lib/prisma";

const PROJECT_ID = "cmslwiwyq0030zhukyb7sq6gs";
const OUT_DIR = "/Users/filipesodredasilva/Documents/AutomaTruth - Oba Oba Utilidades 2";
const CORRECOES_DIR = "/Users/filipesodredasilva/Documents/AutomaTruth - Oba Oba Utilidades 2 - Correcoes";
const REFERENCIA_DIR = "/Users/filipesodredasilva/Documents/AutomaTruth - Oba Oba Utilidades 2 - Fotos de Referencia";

type Item = { sku: string; slots: string[]; correction?: string };

const MAOS_INVISIVEIS =
  "Cuidado com maos: NAO gerar maos fantasma, flutuantes, extras, deformadas ou parcialmente invisiveis sobre ou perto do produto.";

const ITEMS: Item[] = [
  { sku: "7908752904351", slots: ["1-fundo-branco", "4-ambientada"], correction: MAOS_INVISIVEIS },
  { sku: "733", slots: ["2-especificacoes"] },
  { sku: "TC0005", slots: ["2-especificacoes"] },
  { sku: "BAN0024", slots: ["3-avaliacoes"] },
  { sku: "UZ366TR", slots: ["4-ambientada"], correction: "Manter visivel o detalhe da gaveta do organizador, fiel ao produto real." },
  { sku: "TC0008", slots: ["1-fundo-branco"] },
  { sku: "047.012.003", slots: ["1-fundo-branco"] },
  { sku: "OGC02007", slots: ["1-fundo-branco"] },
  { sku: "0305", slots: ["4-ambientada"] },
  { sku: "SR1037", slots: ["2-especificacoes"] },
  { sku: "38921", slots: ["2-especificacoes"] },
  { sku: "TC0016", slots: ["2-especificacoes"] },
  {
    sku: "TC0017",
    slots: ["3-avaliacoes", "4-ambientada"],
    correction: "Cuidado com o tamanho do produto: ele NAO e tao grande quanto foi retratado na versao anterior - respeitar a escala real dele no quadro.",
  },
  { sku: "0431000", slots: ["4-ambientada"] },
  { sku: "25953PI", slots: ["1-fundo-branco"] },
  { sku: "TC0019", slots: ["3-avaliacoes"] },
  { sku: "TC0020", slots: ["4-ambientada"] },
  { sku: "TC0021", slots: ["4-ambientada"] },
  { sku: "TC0022", slots: ["4-ambientada"], correction: "A alca do produto deve ficar exatamente como esta na foto de referencia, sem mudar formato nem posicao." },
  { sku: "134", slots: ["4-ambientada"], correction: "O produto e RETANGULAR, nao quadrado - respeitar essa proporcao real na cena." },
  { sku: "TC0023", slots: ["3-avaliacoes"] },
  { sku: "TC0025", slots: ["2-especificacoes"] },
  { sku: "TC0026", slots: ["3-avaliacoes"] },
  { sku: "TC0027", slots: ["1-fundo-branco"] },
  { sku: "TC0028", slots: ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"] },
  { sku: "TC0029", slots: ["2-especificacoes", "4-ambientada"] },
  { sku: "6207", slots: ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"] },
  { sku: "TC0032", slots: ["3-avaliacoes"] },
  { sku: "0428001", slots: ["3-avaliacoes", "4-ambientada"] },
  { sku: "TC0037", slots: ["1-fundo-branco"] },
  { sku: "TC0040", slots: ["1-fundo-branco"] },
  { sku: "TC0041", slots: ["3-avaliacoes"] },
  {
    sku: "TC0042",
    slots: ["4-ambientada"],
    correction: "Produto na horizontal (deitado), como no uso real - os ganchos precisam ficar fieis a referencia (formato, posicao e quantidade).",
  },
  { sku: "SL0312D", slots: ["2-especificacoes", "4-ambientada"] },
  { sku: "TC0047", slots: ["2-especificacoes"] },
  { sku: "CT0150", slots: ["2-especificacoes"] },
];

function parseArgs(argv: string[]) {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else { out[key] = next; i++; }
    }
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const DRY = Boolean(args.dry);
const ONLY = typeof args.only === "string" ? new Set(args.only.split(",").map((s) => s.trim())) : null;

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const stamp = () => new Date().toLocaleTimeString();

function findRefFile(dir: string, sku: string) {
  if (!existsSync(dir)) return null;
  const hit = readdirSync(dir).find(
    (f) => IMAGE_EXT.has(extname(f).toLowerCase()) && basename(f, extname(f)).trim().toLowerCase() === sku.toLowerCase()
  );
  return hit ? join(dir, hit) : null;
}

function resolveRefPath(sku: string) {
  return findRefFile(CORRECOES_DIR, sku) || findRefFile(REFERENCIA_DIR, sku);
}

function stripHtml(html: string | null | undefined) {
  return String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

async function processItem(item: Item) {
  const refPath = resolveRefPath(item.sku);
  if (!refPath) {
    console.log(`[${stamp()}] ${item.sku}: SEM FOTO DE REFERENCIA (nem em Correcoes nem em Fotos de Referencia) - pulando.`);
    return;
  }

  const product = await prisma.productReview.findFirst({
    where: { projectId: PROJECT_ID, sku: item.sku },
    select: {
      id: true, originalName: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { titleSeo: true, descriptionHtml: true } },
    },
  });
  if (!product) {
    console.log(`[${stamp()}] ${item.sku}: produto nao encontrado no projeto - pulando.`);
    return;
  }
  const ai = product.aiGenerations[0];
  if (!ai?.titleSeo || !ai?.descriptionHtml) {
    console.log(`[${stamp()}] ${item.sku}: sem descricao gerada ainda - pulando.`);
    return;
  }
  const title = ai.titleSeo;
  const desc = stripHtml(ai.descriptionHtml).slice(0, 4000); // espelha text-image-worker.ts (ver comentario la)

  console.log(`\n[${stamp()}] ${item.sku} - ${product.originalName}`);
  console.log(`  referencia: ${refPath}`);
  console.log(`  slots: ${item.slots.join(", ")}${item.correction ? `  (correcao: "${item.correction}")` : ""}`);
  if (DRY) return;

  for (const slotKey of item.slots) {
    const img = IMAGE_SET.find((s: { key: string }) => s.key === slotKey);
    if (!img) {
      console.error(`    ✗ slot desconhecido: ${slotKey}`);
      continue;
    }
    console.log(`  - ${img.label} [${img.key}] gerando...`);
    const prompt = buildPrompt(img, { title, desc, imageCount: 1, artDirection: null, correction: item.correction || "" });
    const genStart = Date.now();
    const gen = runCodexImage({ images: [refPath], prompt });
    const genSec = Math.round((Date.now() - genStart) / 1000);
    if (!gen.ok) {
      if (gen.authError) {
        console.error(`\n🔑 ${gen.error}`);
        console.error(`   No terminal:  codex logout && codex login   (depois rode este comando de novo).`);
        process.exit(2);
      }
      if (gen.blocked) {
        console.error(`    ⛔ bloqueado pela politica de conteudo da OpenAI apos ${genSec}s - pulando este slot.`);
        continue;
      }
      console.error(`    ✗ falhou apos ${genSec}s: ${gen.error}`);
      continue;
    }
    const destDir = join(OUT_DIR, item.sku);
    mkdirSync(destDir, { recursive: true });
    const dest = join(destDir, `${img.key}.png`);
    copyFileSync(gen.path, dest);
    console.log(`    ✔ salva em ${genSec}s: ${dest}`);
  }
}

async function main() {
  const items = ONLY ? ITEMS.filter((i) => ONLY.has(i.sku)) : ITEMS;
  console.log(`${DRY ? "[DRY-RUN] " : ""}Regerando correcoes de ${items.length} produto(s). Saida: ${OUT_DIR}`);
  for (const item of items) {
    try {
      await processItem(item);
    } catch (e) {
      console.error(`[${stamp()}] erro em ${item.sku}: ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`\n[${stamp()}] concluido.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
