import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getSessionUser } from "@/lib/session";
import { SourcingTester } from "@/components/SourcingTester";

export const dynamic = "force-dynamic";

export default async function SourcingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Analise de produtos (sourcing)</h1>
        <p className="mt-1 text-sm text-slate-600">
          Fase 1: teste a analise de 1 produto no Mercado Livre — concorrencia, preco, quanto sobra apos as taxas e um score
          de atratividade. Em breve: importar a lista do cliente, rodar em lote e escolher os melhores.
        </p>
      </div>
      <SourcingTester />
    </AppShell>
  );
}
