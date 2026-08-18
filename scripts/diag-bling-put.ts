// Reproducao INSTRUMENTADA do envio de UM produto pro Bling: mostra o payload
// (midia), a resposta CRUA do Bling no PUT de limpeza e no PUT real, e o estado
// final do produto la. E o mesmo update que o botao da tela faz - so que falando.
// Uso: $env:DATABASE_URL="..."; npx tsx scripts/diag-bling-put.ts --sku APARADORBARCARIOLA
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { blingFetch } from "../lib/bling-client";
import { buildBlingProductPayload, type ExportProduct } from "../lib/bling-api-export";

const sku = (() => {
  const i = process.argv.indexOf("--sku");
  return i >= 0 ? process.argv[i + 1] : "APARADORBARCARIOLA";
})();

const INCLUDE = {
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
  decisions: { orderBy: { createdAt: "desc" as const }, take: 1 },
  candidates: true,
  images: true
};

async function main() {
  const parent = (await prisma.productReview.findFirst({
    where: { sku },
    include: INCLUDE
  })) as ExportProduct | null;
  if (!parent?.projectId || !parent.blingProductId) {
    console.log(`Produto sku=${sku} nao encontrado ou sem blingProductId.`);
    return;
  }
  const variations = parent.sku
    ? ((await prisma.productReview.findMany({
        where: { projectId: parent.projectId, relationType: "variation", parentSku: parent.sku },
        include: INCLUDE
      })) as ExportProduct[])
    : [];
  console.log(`Produto: ${parent.originalName} (blingId ${parent.blingProductId}), ${variations.length} variacao(oes)\n`);

  const payload = buildBlingProductPayload(parent, variations);
  const links = payload.midia?.imagens.imagensURL ?? [];
  console.log(`[payload] midia presente: ${payload.midia ? "SIM" : "NAO"} — ${links.length} link(s)`);
  for (const l of links) console.log(`  ${l.link.slice(0, 110)}`);
  if (variations.length) console.log(`  (produto com variacoes — teste preferindo um SEM variacoes)`);

  const id = parent.blingProductId;

  // PUT 1: limpar imagens (mesmo passo do fix 37c06fb)
  const cleared = { ...payload, ...(payload.midia ? { midia: { imagens: { imagensURL: [] } } } : {}) };
  const r1 = await blingFetch(`/produtos/${id}`, { method: "PUT", body: cleared }, parent.projectId);
  console.log(`\n[PUT limpar] HTTP ${r1.status}  resposta: ${JSON.stringify(r1.body).slice(0, 500)}`);

  // PUT 2: update real com as imagens
  const r2 = await blingFetch(`/produtos/${id}`, { method: "PUT", body: payload }, parent.projectId);
  console.log(`\n[PUT real]   HTTP ${r2.status}  resposta: ${JSON.stringify(r2.body).slice(0, 800)}`);

  // Leitura final
  await new Promise((r) => setTimeout(r, 3000));
  const g = await blingFetch<{ data?: { midia?: unknown } }>(`/produtos/${id}`, {}, parent.projectId);
  console.log(`\n[GET final]  HTTP ${g.status}  midia: ${JSON.stringify((g.body?.data as Record<string, unknown>)?.midia ?? "(ausente)").slice(0, 500)}`);

  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
