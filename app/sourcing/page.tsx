import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getSessionUser } from "@/lib/session";
import { SourcingWorkbench } from "@/components/SourcingWorkbench";

export const dynamic = "force-dynamic";

export default async function SourcingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Análise de produtos (sourcing)</h1>
        <p className="mt-1 text-sm text-slate-600">
          Cole a lista do cliente (nome + código de barras + custo), rode no Mercado Livre em lote e veja quais valem a pena — concorrência, preço,
          quanto sobra após as taxas e um score de atratividade. O código de barras casa o produto com confiança.
        </p>
      </div>
      <SourcingWorkbench />
    </AppShell>
  );
}
