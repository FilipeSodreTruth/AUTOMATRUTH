import Link from "next/link";
import { LineChart } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { MlPricingPanel } from "@/components/MlPricingPanel";
import { PricingBatchBrowserSearch } from "@/components/PricingBatchBrowserSearch";
import { PricingImportForm } from "@/components/PricingImportForm";
import { PricingResultCard } from "@/components/PricingResultCard";
import { PricingResetButton } from "@/components/PricingResetButton";
import { Kicker, Panel, StatTile } from "@/components/hud";
import { redirect } from "next/navigation";
import { getCurrentProject } from "@/lib/project-context";
import { money, shortDate } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export default async function PricingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const currentProject = await getCurrentProject(user);

  // Precificacao e global, mas cada usuario ve apenas as proprias rodadas
  // (admin ve a mais recente de qualquer usuario).
  const latestRun = await prisma.pricingRun.findFirst({
    where: isAdmin(user) ? {} : { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: {
      results: {
        orderBy: [{ rowNumber: "asc" }, { createdAt: "asc" }],
        include: { competitors: { orderBy: [{ isValidForPricing: "desc" }, { reviewStatus: "asc" }, { price: "asc" }], take: 30 } }
      }
    }
  });

  const results = latestRun?.results ?? [];
  const okResults = results.filter((item) => item.status === "ok");
  const suggestedPrices = okResults.map((item) => item.suggestedPrice).filter((value): value is number => typeof value === "number");

  return (
    <AppShell>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>PRECIFICACAO</Kicker>
          <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Precificacao por planilha</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Importe produtos e custos; a categoria e a taxa do Mercado Livre sao buscadas automaticamente, e as regras de imposto, taxa extra e margem sao aplicadas na tela.</p>
        </div>
        <Link
          href="/precificacao/historico"
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-[10px] border px-3 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
        >
          <LineChart size={16} /> Historico de precos
        </Link>
      </div>

      {currentProject ? (
        <MlPricingPanel projectId={currentProject.id} />
      ) : (
        <Panel variant="flat" className="mb-6 p-5 text-sm" style={{ color: "var(--muted)" }}>
          Abra um projeto para gerar os precos ML dos produtos dele (a partir da planilha com a coluna Custo).
        </Panel>
      )}

      <PricingImportForm />

      <div className="mt-8">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <div className="mr-auto">
            <h2 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Ultima rodada</h2>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              {latestRun ? `${latestRun.name || "Rodada"} · ${shortDate(latestRun.createdAt)}` : "Nenhuma rodada processada ainda."}
            </p>
          </div>
          {latestRun && <PricingBatchBrowserSearch />}
          {latestRun && <PricingResetButton />}
        </div>

        {latestRun && (
          <>
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile label="Produtos" value={results.length} />
              <StatTile label="OK" value={latestRun.okRows} accent />
              <StatTile label="Falhas" value={latestRun.errorRows} />
              <StatTile label="Preco sugerido medio" value={money(average(suggestedPrices))} />
            </div>

            <div className="grid gap-3 xl:grid-cols-2">
              {results.map((item) => (
                <PricingResultCard key={item.id} result={item} />
              ))}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export const dynamic = "force-dynamic";
