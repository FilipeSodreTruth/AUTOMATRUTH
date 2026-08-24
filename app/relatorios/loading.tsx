import { AppShell } from "@/components/AppShell";
import { Kicker, Panel } from "@/components/hud";

// Esqueleto imediato: sem isto a navegacao entre semanas parece travada — o
// clique nao dava sinal nenhum ate a pagina inteira ficar pronta.
export default function Loading() {
  return (
    <AppShell role="admin">
      <div className="mb-5">
        <Kicker>RELATÓRIO</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Relatório de produtos</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Carregando…</p>
      </div>
      <Panel variant="showcase" className="mb-6 p-5">
        <div className="animate-pulse h-56 w-full rounded-lg" style={{ background: "var(--line)" }} />
      </Panel>
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Panel variant="flat" className="p-5">
          <div className="animate-pulse h-72 w-full rounded-lg" style={{ background: "var(--line)" }} />
        </Panel>
        <Panel variant="showcase" className="p-5">
          <div className="animate-pulse h-72 w-full rounded-lg" style={{ background: "var(--line)" }} />
        </Panel>
      </div>
    </AppShell>
  );
}
