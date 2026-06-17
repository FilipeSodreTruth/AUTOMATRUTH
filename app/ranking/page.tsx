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
        <p className="mt-1 text-sm text-slate-600">Mais vendidos do Mercado Livre por nicho, com faixa de preco real dos concorrentes.</p>
      </div>
      <Card className="mb-6 p-5"><RankingSearch /></Card>
      {latest && results.length > 0 && (
        <p className="mb-3 text-sm text-slate-600">
          Mostrando <span className="font-semibold">{latest.niche}</span> · {results.length} mais vendidos
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {results.map((item: any, index) => <RankingProductCard key={`${item.catalogProductId ?? item.id ?? item.title ?? index}`} item={item} position={item.position ?? index + 1} />)}
      </div>
      {results.length === 0 && <Card className="p-8 text-center text-sm text-slate-500">Nenhum ranking ainda. Busque um nicho acima.</Card>}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
