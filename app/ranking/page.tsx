import { AppShell } from "@/components/AppShell";
import { RankingProductCard } from "@/components/RankingProductCard";
import { RankingSearch } from "@/components/RankingSearch";
import { Card } from "@/components/ui";
import { fromJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export default async function RankingPage() {
  const latest = await prisma.rankingResult.findFirst({ orderBy: { createdAt: "desc" } });
  const results = fromJsonString<any[]>(latest?.results, []);
  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Ranking visual por nicho</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Modulo preparado para receber mais vendidos via n8n.</p>
      </div>
      <Card className="mb-6 p-5"><RankingSearch /></Card>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {results.map((item: any, index) => <RankingProductCard key={`${item.id ?? item.title ?? index}`} item={item} position={index + 1} />)}
      </div>
      {results.length === 0 && <Card className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Nenhum ranking importado ainda.</Card>}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
