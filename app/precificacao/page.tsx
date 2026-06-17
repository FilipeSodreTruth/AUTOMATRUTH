import Link from "next/link";
import { LineChart } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PricingBatchBrowserSearch } from "@/components/PricingBatchBrowserSearch";
import { PricingImportForm } from "@/components/PricingImportForm";
import { PricingCompetitorReview } from "@/components/PricingCompetitorReview";
import { PricingResetButton } from "@/components/PricingResetButton";
import { Card } from "@/components/ui";
import { redirect } from "next/navigation";
import { money, shortDate } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export default async function PricingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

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
  const competitorAverages = okResults.map((item) => item.competitorAverage).filter((value): value is number => typeof value === "number");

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
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
              <SummaryCard label="Produtos" value={results.length} />
              <SummaryCard label="OK" value={latestRun.okRows} />
              <SummaryCard label="Falhas" value={latestRun.errorRows} />
              <SummaryCard label="Preco sugerido medio" value={money(average(suggestedPrices))} />
              <SummaryCard label="Media concorrente" value={money(average(competitorAverages))} />
              <SummaryCard label="Status" value={latestRun.status} />
            </div>

            <Card className="p-5">
              <div className="max-h-[520px] overflow-auto rounded-md border border-slate-200">
                <table className="w-full min-w-[1260px] text-left text-sm">
                  <thead className="bg-slate-100 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Linha</th>
                      <th className="px-3 py-2">Produto</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Custo</th>
                      <th className="px-3 py-2">Atual</th>
                      <th className="px-3 py-2">Sugerido</th>
                      <th className="px-3 py-2">Media concorrente</th>
                      <th className="px-3 py-2">Conc.</th>
                      <th className="px-3 py-2">Taxa ML</th>
                      <th className="px-3 py-2">Frete</th>
                      <th className="px-3 py-2">Margem</th>
                      <th className="px-3 py-2">Comparacao</th>
                      <th className="px-3 py-2">Erro</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {results.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2">{item.rowNumber ?? "-"}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium">{item.productName}</div>
                          <div className="text-xs text-slate-500">{item.categoryName || item.categoryId || "-"}</div>
                          <PricingCompetitorReview productResultId={item.id} productName={item.productName} competitors={item.competitors} />
                        </td>
                        <td className="px-3 py-2">{item.sku || "-"}</td>
                        <td className="px-3 py-2">{money(item.cost)}</td>
                        <td className="px-3 py-2">{money(item.currentPrice)}</td>
                        <td className="px-3 py-2 font-semibold">{money(item.suggestedPrice)}</td>
                        <td className="px-3 py-2">{money(item.competitorAverage)}</td>
                        <td className="px-3 py-2">{item.competitorCount}</td>
                        <td className="px-3 py-2">{formatPercent(item.marketplaceFeePercent)}</td>
                        <td className="px-3 py-2">{money(item.shippingCostAmount)}</td>
                        <td className="px-3 py-2">{formatPercent(item.desiredMarginPercent)}</td>
                        <td className="px-3 py-2">{item.competitivenessStatus || "-"}</td>
                        <td className="px-3 py-2 text-red-700">{item.error || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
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

function formatPercent(value?: number | null) {
  return typeof value === "number" ? `${value.toFixed(2).replace(".", ",")}%` : "-";
}

export const dynamic = "force-dynamic";
