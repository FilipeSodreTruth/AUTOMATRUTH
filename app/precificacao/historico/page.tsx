import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PriceHistoryView } from "@/components/PriceHistoryView";
import { getSessionUser } from "@/lib/session";

export default async function PriceHistoryPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <AppShell>
      <div className="mb-6">
        <Link href="/precificacao" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft size={15} /> Precificacao
        </Link>
        <h1 className="text-2xl font-bold">Historico de precos</h1>
        <p className="mt-1 text-sm text-slate-600">Tendencia do preco mediano dos concorrentes por produto, acumulada a cada rodada de precificacao.</p>
      </div>
      <PriceHistoryView />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
