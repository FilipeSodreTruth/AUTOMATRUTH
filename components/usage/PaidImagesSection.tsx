import Link from "next/link";
import { Chip, Kicker, Panel, StatTile } from "@/components/hud";
import { usdToBrl } from "@/lib/image-cost";
import { groupPaid, summarizePaid, type PaidLogEntry } from "@/lib/paid-image-report";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const usd = (n: number) => `$${n.toFixed(2)}`;
const brl = (n: number) => `R$${n.toFixed(2).replace(".", ",")}`;

export type PaidRecentRow = {
  id: string;
  createdAt: Date;
  productName: string | null;
  slot: string;
  userEmail: string | null;
  teamName: string | null;
  costUsd: number;
};

// Link estilizado de filtro (view/period). Server component puro: o toggle e
// via querystring, sem JS de cliente.
function FilterLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-full border px-3 py-1 text-xs font-semibold"
      style={{
        borderColor: active ? "var(--green-text)" : "var(--line)",
        color: active ? "var(--green-text)" : "var(--muted)",
        background: active ? "color-mix(in srgb, var(--green-text) 12%, transparent)" : "transparent",
      }}
    >
      {children}
    </Link>
  );
}

export function PaidImagesSection({
  logs,
  recent,
  view,
  period,
  rate,
  admin,
}: {
  logs: PaidLogEntry[];
  recent: PaidRecentRow[];
  view: "team" | "user";
  period: number | null;
  rate: number;
  admin: boolean;
}) {
  const summary = summarizePaid(logs);
  const groups = groupPaid(logs, view);
  const q = (v: string, p: string) => `/usage?view=${v}&period=${p}`;
  const periodKey = period === 7 ? "7" : period === 30 ? "30" : "all";

  return (
    <section className="mt-10">
      <Kicker>OPENAI — API PAGA</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Imagens pagas (chave OpenAI)</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Cards de texto (slots 2/3) gerados pela API paga — uma chave por time. Valores estimados por chamada;
        o extrato oficial e a Usage da OpenAI de cada chave.
        {!admin && " Voce esta vendo apenas o seu proprio uso."}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <FilterLink href={q("team", periodKey)} active={view === "team"}>Por time</FilterLink>
        <FilterLink href={q("user", periodKey)} active={view === "user"}>Por usuário</FilterLink>
        <span className="mx-2 h-4 w-px" style={{ background: "var(--line)" }} />
        <FilterLink href={q(view, "7")} active={period === 7}>7 dias</FilterLink>
        <FilterLink href={q(view, "30")} active={period === 30}>30 dias</FilterLink>
        <FilterLink href={q(view, "all")} active={period === null}>Tudo</FilterLink>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <StatTile label="Imagens pagas" value={fmt(summary.images)} showcase />
        <StatTile label="Gasto total" value={`${usd(summary.costUsd)} · ${brl(usdToBrl(summary.costUsd, rate))}`} showcase accent />
        <StatTile label="Custo médio / imagem" value={`${usd(summary.avgUsd)} · ${brl(usdToBrl(summary.avgUsd, rate))}`} showcase />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel variant="showcase" className="p-5">
          <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>
            {view === "team" ? "Gasto por time" : "Gasto por usuario"}
          </h3>
          {groups.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">{view === "team" ? "Time" : "Usuario"}</th>
                    <th className="pb-2 text-right">Imagens</th>
                    <th className="pb-2 text-right">Gasto</th>
                    <th className="pb-2 text-right">Média/img</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {groups.map((g) => (
                    <tr key={g.key}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{g.label}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(g.images)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>
                        {usd(g.costUsd)} <span style={{ color: "var(--muted)" }}>· {brl(usdToBrl(g.costUsd, rate))}</span>
                      </td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{usd(g.avgUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma imagem paga no periodo.</p>
          )}
        </Panel>

        <Panel variant="flat" className="p-5">
          <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Ultimas geracoes (30)</h3>
          {recent.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Quando</th>
                    <th className="pb-2">Produto</th>
                    <th className="pb-2">Slot</th>
                    <th className="pb-2">{"Usuario / time"}</th>
                    <th className="pb-2 text-right">Custo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {recent.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 tabular-nums text-xs" style={{ color: "var(--muted)" }}>
                        {new Date(r.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.productName || "-"}</td>
                      <td className="py-2"><Chip tone="ok">{r.slot.replace(/^\d-/, "")}</Chip></td>
                      <td className="py-2 text-xs" style={{ color: "var(--muted)" }}>
                        {r.userEmail || "-"}{r.teamName ? ` · ${r.teamName}` : ""}
                      </td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{usd(r.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma geracao paga no periodo.</p>
          )}
        </Panel>
      </div>
    </section>
  );
}
