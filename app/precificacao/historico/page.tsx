import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PriceHistoryView } from "@/components/PriceHistoryView";
import { Kicker } from "@/components/hud";
import { getSessionUser, isCliente } from "@/lib/session";

export default async function PriceHistoryPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Link
          href="/precificacao"
          className="mb-3 inline-flex items-center gap-1 text-sm hover:underline"
          style={{ color: "var(--muted)" }}
        >
          <ArrowLeft size={15} /> Precificação
        </Link>
        <Kicker>HISTÓRICO</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Histórico de preços</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Tendência do preço mediano dos concorrentes por produto, acumulada a cada rodada de precificação.</p>
      </div>
      <PriceHistoryView />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
