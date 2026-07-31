import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { RankingProductCard } from "@/components/RankingProductCard";
import { RankingSearch } from "@/components/RankingSearch";
import { Kicker, Panel } from "@/components/hud";
import { fromJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export default async function RankingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");

  const latest = await prisma.rankingResult.findFirst({ orderBy: { createdAt: "desc" } });
  const results = fromJsonString<any[]>(latest?.results, []);
  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>RANKING</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Ranking visual por nicho</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Mais vendidos do Mercado Livre por nicho, com faixa de preço real dos concorrentes.</p>
      </div>
      <Panel variant="showcase" className="mb-6 p-5"><RankingSearch /></Panel>
      {latest && results.length > 0 && (
        <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
          Mostrando <span className="font-semibold" style={{ color: "var(--ink)" }}>{latest.niche}</span> ·{" "}
          <span className="tabular-nums font-semibold" style={{ color: "var(--green-text)" }}>{results.length}</span> mais vendidos
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {results.map((item: any, index) => <RankingProductCard key={`${item.catalogProductId ?? item.id ?? item.title ?? index}`} item={item} position={item.position ?? index + 1} />)}
      </div>
      {results.length === 0 && (
        <Panel variant="flat" className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>
          Nenhum ranking ainda. Busque um nicho acima.
        </Panel>
      )}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
