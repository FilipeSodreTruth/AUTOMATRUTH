import { Chip, Kicker, Panel, StatTile } from "@/components/hud";
import type { Tone } from "@/lib/hud";
import { sumClientReport, type ClientReportRow } from "@/lib/client-report";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const brl = (n: number) =>
  `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const dia = (d: Date | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

const ESTADO: Record<ClientReportRow["usage"]["state"], { tone: Tone; label: string }> = {
  ativa: { tone: "ok", label: "ativa" },
  grace: { tone: "warn", label: "carência" },
  bloqueada: { tone: "danger", label: "bloqueada" },
};

// Margem e o unico numero que muda de cor: verde no lucro, vermelho no prejuizo.
// O resto da tabela fica em tom neutro para o olho cair direto na coluna que decide.
const marginColor = (v: number) => (v < 0 ? "var(--danger)" : "var(--green-text)");

export function ClientAccountsSection({ rows, rate }: { rows: ClientReportRow[]; rate: number }) {
  const total = sumClientReport(rows);

  return (
    <section className="mt-10">
      <Kicker>COMERCIAL — CONTAS CLIENTE</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Clientes</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Uso contratado × custo real de IA × receita dos pacotes × margem, por conta. Custo convertido a
        R$ {rate.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} por dólar;
        receita = soma dos pacotes com valor informado.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <StatTile label="Receita" value={brl(total.revenueBrl)} showcase />
        <StatTile label="Custo de IA" value={brl(total.costBrl)} showcase />
        <StatTile label="Margem" value={`${brl(total.marginBrl)} · ${pct(total.marginPct)}`} showcase accent />
      </div>

      <Panel variant="flat" className="mt-6 p-5">
        <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por conta</h3>
        {rows.length ? (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                <tr>
                  <th className="pb-2">Conta</th>
                  <th className="pb-2 text-right">Contratado</th>
                  <th className="pb-2 text-right">Consumido</th>
                  <th className="pb-2 text-right">Saldo</th>
                  <th className="pb-2 text-right">Reservado</th>
                  <th className="pb-2">Validade</th>
                  <th className="pb-2">Estado</th>
                  <th className="pb-2 text-right">Custo IA</th>
                  <th className="pb-2 text-right">Receita</th>
                  <th className="pb-2 text-right">Margem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]">
                {rows.map((r) => {
                  const estado = ESTADO[r.usage.state];
                  return (
                    <tr key={r.usage.accountId}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.usage.accountName}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(r.usage.totalCredits)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(r.usage.consumed)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.usage.balance)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(r.usage.reserved)}</td>
                      <td className="py-2 tabular-nums text-xs" style={{ color: "var(--muted)" }}>{dia(r.usage.validUntil)}</td>
                      <td className="py-2"><Chip tone={estado.tone}>{estado.label}</Chip></td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{brl(r.costBrl)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{brl(r.revenueBrl)}</td>
                      <td className="py-2 text-right tabular-nums font-semibold" style={{ color: marginColor(r.marginBrl) }}>
                        {brl(r.marginBrl)} <span className="text-xs font-normal" style={{ color: "var(--muted)" }}>{pct(r.marginPct)}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t" style={{ borderColor: "var(--line)" }}>
                <tr>
                  <td className="pt-3 font-semibold" style={{ color: "var(--ink)" }}>Total ({fmt(total.contas)})</td>
                  <td className="pt-3 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(total.totalCredits)}</td>
                  <td className="pt-3 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(total.consumed)}</td>
                  <td className="pt-3 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(total.balance)}</td>
                  <td className="pt-3 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(total.reserved)}</td>
                  <td className="pt-3" />
                  <td className="pt-3" />
                  <td className="pt-3 text-right tabular-nums" style={{ color: "var(--ink)" }}>{brl(total.costBrl)}</td>
                  <td className="pt-3 text-right tabular-nums" style={{ color: "var(--ink)" }}>{brl(total.revenueBrl)}</td>
                  <td className="pt-3 text-right tabular-nums font-semibold" style={{ color: marginColor(total.marginBrl) }}>
                    {brl(total.marginBrl)} <span className="text-xs font-normal" style={{ color: "var(--muted)" }}>{pct(total.marginPct)}</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma conta cliente cadastrada ainda.</p>
        )}
      </Panel>
    </section>
  );
}
