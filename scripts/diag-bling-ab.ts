// A/B READ-ONLY definitivo: compara o que CADA conta Bling gravou para exports
// recentes feitos pelo MESMO app. Acha os exports das ultimas horas em todos os
// projetos, e para cada um le o produto na API do Bling da respectiva conta.
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { blingFetch } from "../lib/bling-client";

async function main() {
  const desde = new Date(Date.now() - 6 * 3600 * 1000);
  const exps = await prisma.productReview.findMany({
    where: { blingExportedAt: { gte: desde }, blingProductId: { not: null } },
    orderBy: { blingExportedAt: "desc" },
    take: 12,
    select: {
      originalName: true, sku: true, blingProductId: true, blingExportedAt: true, blingExportAction: true,
      images: { select: { status: true } },
      project: { select: { id: true, name: true } }
    }
  });
  console.log(`${exps.length} export(s) para o Bling nas últimas 6h (todos os projetos):\n`);

  const vistos = new Set<string>();
  for (const e of exps) {
    const chave = `${e.project?.id}:${e.blingProductId}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const aprovadas = e.images.filter((i) => i.status === "approved").length;
    console.log(`— [${e.project?.name}] ${e.originalName?.slice(0, 45)} (sku ${e.sku ?? "-"})`);
    console.log(`  ${e.blingExportedAt?.toISOString()}  acao=${e.blingExportAction}  blingId=${e.blingProductId}  fotos aprovadas no app: ${aprovadas}`);
    try {
      const res = await blingFetch<{ data?: { midia?: { imagens?: { externas?: unknown[]; internas?: unknown[]; imagensURL?: unknown[] } } } }>(
        `/produtos/${e.blingProductId}`, {}, e.project!.id
      );
      if (!res.ok) {
        console.log(`  Bling GET: HTTP ${res.status} ${JSON.stringify(res.body).slice(0, 120)}`);
      } else {
        const img = res.body?.data?.midia?.imagens ?? {};
        const n = (arr?: unknown[]) => (Array.isArray(arr) ? arr.length : 0);
        console.log(`  Bling gravou -> internas: ${n(img.internas)} | externas: ${n(img.externas)} | imagensURL: ${n(img.imagensURL)}`);
        const primeira = (img.internas?.[0] ?? img.externas?.[0]) as { link?: string; linkMiniatura?: string } | undefined;
        if (primeira) console.log(`  primeira: ${(primeira.link ?? primeira.linkMiniatura ?? "").slice(0, 100)}`);
      }
    } catch (err) {
      console.log(`  Bling GET falhou: ${err instanceof Error ? err.message : err}`);
    }
    console.log("");
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
