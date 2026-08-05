import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { LayoutRoboInstallPanel } from "@/components/LayoutRoboInstallPanel";
import { getSessionUser, isCliente } from "@/lib/session";

export default async function RoboLayoutPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>FERRAMENTA</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>
          Robô de layout (Nuvemshop)
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Instale o agente que ajusta o layout das lojas Nuvemshop dos clientes.
        </p>
      </div>
      <LayoutRoboInstallPanel />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
