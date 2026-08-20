// ===========================================================================
// DIAGNOSTICO TEMPORARIO (read-only no banco): gera os cards 2/3 de UM produto
// pelo CODEX local (assinatura, R$0) usando exatamente o mesmo prompt que o
// worker pago manda pra API, pra comparar qualidade lado a lado.
//
// NAO escreve nada no banco e NAO mexe em ProductImage - so le o produto e
// salva os PNGs numa pasta local.
//
//   npx tsx scripts/diag-comparar-codex-vs-api.ts --product <id> [--slots 2-especificacoes,3-avaliacoes]
// ===========================================================================
import { mkdirSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { resolveAiReferenceUrls, orderReferencesForSlot } from "../lib/candidate-media";
import { fromJsonString } from "../lib/json";
// @ts-expect-error -- .mjs sem .d.mts no escopo do tsc; resolvido em runtime pelo tsx
import { IMAGE_SET, buildPrompt } from "./image-prompt.mjs";
// @ts-expect-error -- idem
import { runCodexImage } from "./codex-image-lib.mjs";

const prisma = new PrismaClient();
const args = Object.fromEntries(
  process.argv.slice(2).reduce<string[][]>((acc, a, i, arr) => {
    if (a.startsWith("--")) acc.push([a.slice(2), arr[i + 1]?.startsWith("--") ? "true" : arr[i + 1] ?? "true"]);
    return acc;
  }, [])
);

const productId = String(args.product || "");
const slots = String(args.slots || "2-especificacoes,3-avaliacoes").split(",").map((s) => s.trim()).filter(Boolean);
const outDir = join(process.cwd(), "comparacao-codex");

const stripHtml = (h?: string | null) =>
  String(h || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

(async () => {
  if (!productId) throw new Error("passe --product <id>");

  const p = await prisma.productReview.findUnique({
    where: { id: productId },
    select: {
      id: true, sku: true, originalName: true, brand: true,
      aiReferenceSource: true, aiReferenceImages: true, referencePhotoUrls: true, manualPhotoUrl: true,
      imageArtDirection: true,
      aiGenerations: { select: { titleSeo: true, descriptionHtml: true }, orderBy: { createdAt: "desc" }, take: 1 },
      decisions: { select: { candidateId: true } },
      candidates: { select: { id: true, imageUrl: true, pictures: true } },
    },
  });
  if (!p) throw new Error("produto nao encontrado");

  const decided = p.decisions[0]?.candidateId;
  const linked = (decided ? p.candidates.find((c) => c.id === decided) : p.candidates[0]) ?? null;
  const referenceUrls = resolveAiReferenceUrls({
    aiReferenceSource: p.aiReferenceSource,
    aiReferenceImages: p.aiReferenceImages,
    referencePhotoUrls: p.referencePhotoUrls,
    manualPhotoUrl: p.manualPhotoUrl,
    candidate: linked,
  }).slice(0, 6);
  if (!referenceUrls.length) throw new Error("produto sem foto de referencia");

  const ai = p.aiGenerations[0];
  const title = (ai?.titleSeo || p.originalName || "Produto").trim();
  const desc = (stripHtml(ai?.descriptionHtml) || [p.brand, p.sku].filter(Boolean).join(" ")).slice(0, 4000);
  const artDirection = fromJsonString<unknown>(p.imageArtDirection, null);

  mkdirSync(outDir, { recursive: true });
  console.log(`produto: ${title}\nbrief em cache: ${artDirection ? "SIM" : "NAO"}\nsaida: ${outDir}\n`);

  for (const slot of slots) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const img = (IMAGE_SET as any[]).find((i) => i.key === slot);
    if (!img) { console.log(`  ${slot}: slot desconhecido (os 5/6 nao passam pelo robo)`); continue; }

    // Mesma escolha de referencia por slot que o worker faz.
    const url = orderReferencesForSlot(referenceUrls, artDirection, slot)[0];
    const refPath = join(outDir, `ref-${slot}.jpg`);
    if (!existsSync(refPath)) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`falha ao baixar referencia (${res.status})`);
      writeFileSync(refPath, Buffer.from(await res.arrayBuffer()));
    }

    // target "codex": mesmo prompt do worker, com a regra propria do $imagegen.
    const prompt: string = buildPrompt(img, { title, desc, imageCount: 1, artDirection, correction: "", target: "codex" });
    writeFileSync(join(outDir, `prompt-${slot}.txt`), prompt);

    console.log(`  ${slot}: gerando pelo Codex (pode demorar 1-3 min)...`);
    const t0 = Date.now();
    const gen = runCodexImage({ images: [refPath], prompt });
    const secs = Math.round((Date.now() - t0) / 1000);
    if (!gen?.ok) { console.log(`  ${slot}: FALHOU apos ${secs}s -> ${gen?.error || "sem motivo"}`); continue; }

    const dest = join(outDir, `codex-${slot}.png`);
    copyFileSync(gen.path, dest);
    const u = gen.usage?.tokens;
    console.log(`  ${slot}: OK em ${secs}s -> ${dest}${u ? `  (tokens Codex: ${u.total})` : ""}`);
  }

  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
