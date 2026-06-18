import Link from "next/link";
import { LineChart } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { MlPricingPanel } from "@/components/MlPricingPanel";
import { PricingBatchBrowserSearch } from "@/components/PricingBatchBrowserSearch";
import { PricingImportForm } from "@/components/PricingImportForm";
import { PricingResultCard } from "@/components/PricingResultCard";
import { PricingResetButton } from "@/components/PricingResetButton";
import { Card } from "@/components/ui";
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
          <h1 className="text-2xl font-bold">Precificacao por planilha</h1>
          <p className="mt-1 text-sm text-slate-600">Importe produtos e custos; a categoria e a taxa do Mercado Livre sao buscadas automaticamente, e as regras de imposto, taxa extra e margem sao aplicadas na tela.</p>
        </div>
        <Link
          href="/precificacao/historico"
          className="inline-flex shrink-0 items-center gap-2 rounded-[10px] border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <LineChart size={16} /> Historico de precos
        </Link>
      </div>

      {currentProject ? (
        <MlPricingPanel projectId={currentProject.id} />
      ) : (
        <Card className="mb-6 p-5 text-sm text-slate-600">Abra um projeto para gerar os precos ML dos produtos dele (a partir da planilha com a coluna Custo).</Card>
      )}

      <PricingImportForm />

      <div className="mt-8">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <div className="mr-auto">
            <h2 className="text-lg font-semibold">Ultima rodada</h2>
            <p className="mt-1 text-sm text-slate-600">
              {latestRun ? `${latestRun.name || "Rodada"} · ${shortDate(latestRun.createdAt)}` : "Nenhuma rodada processada ainda."}
            </p>
          </div>
          {latestRun && <PricingBatchBrowserSearch />}
          {latestRun && <PricingResetButton />}
        </div>

        {latestRun && (
          <>
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <SummaryCard label="Produtos" value={results.length} />
              <SummaryCard label="OK" value={latestRun.okRows} />
              <SummaryCard label="Falhas" value={latestRun.errorRows} />
              <SummaryCard label="Preco sugerido medio" value={money(average(suggestedPrices))} />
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

function SummaryCard({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-2 text-xl font-bold">{value}</p>
    </Card>
  );
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

export const dynamic = "force-dynamic";
