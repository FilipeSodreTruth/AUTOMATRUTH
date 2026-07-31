import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getSessionUser, isCliente } from "@/lib/session";
import { SourcingWorkbench } from "@/components/SourcingWorkbench";
import { Kicker } from "@/components/hud";

export const dynamic = "force-dynamic";

export default async function SourcingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>SOURCING</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Análise de produtos (sourcing)</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Cole a lista do cliente (nome + código de barras + custo), rode no Mercado Livre em lote e veja quais valem a pena — concorrência, preço,
          quanto sobra após as taxas e um score de atratividade. O código de barras casa o produto com confiança.
        </p>
      </div>
      <SourcingWorkbench />
    </AppShell>
  );
}
