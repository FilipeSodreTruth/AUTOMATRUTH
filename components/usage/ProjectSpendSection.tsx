import { Kicker, Panel } from "@/components/hud";
import type { ProjectSpendRow, RobotQuotaSpendRow } from "@/lib/codex-usage-report";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const pct = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const pp = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p.`;
const contas = (c: string[]) => (c.length ? c.join(", ") : "—");

export function ProjectSpendSection({ porProjeto, quotaSpend }: {
  porProjeto: ProjectSpendRow[];
  quotaSpend: RobotQuotaSpendRow[];
}) {
  return (
    <section className="mt-10">
      <Kicker>ROBÔ DE IMAGENS</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Consumo do Codex por operador e conta</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Cada imagem concluída atualiza a leitura da cota. A variação semanal soma a diferença em pontos percentuais
        desde a leitura anterior daquela conta. O percentual atual é da conta compartilhada inteira.
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel variant="flat" className="p-5">
          <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por operador e conta · janela semanal atual</h3>
          {quotaSpend.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Operador</th>
                    <th className="pb-2">Conta Codex</th>
                    <th className="pb-2 text-right">Imagens</th>
                    <th className="pb-2 text-right">Tokens do robô</th>
                    <th className="pb-2 text-right">Variação semanal (p.p.)</th>
                    <th className="pb-2 text-right">Uso atual da conta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {quotaSpend.map((d) => (
                    <tr key={`${d.operatorLabel}:${d.account}:${d.resetsAt?.toISOString() || "unknown"}`}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{d.operatorLabel}</td>
                      <td className="py-2 text-xs" style={{ color: "var(--muted)" }}>{d.account}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(d.imagens)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(d.tokens)}</td>
                      <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>
                        {d.weeklyDeltaPercent === null ? "sem delta observado" : `+${pp(d.weeklyDeltaPercent)}`}
                      </td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>
                        {d.accountPercent === null ? "—" : pct(d.accountPercent)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma leitura do robô nesta janela ainda.</p>
          )}
        </Panel>

        <Panel variant="flat" className="p-5">
          <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por projeto</h3>
          {porProjeto.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Projeto</th>
                    <th className="pb-2">Dono</th>
                    <th className="pb-2">Conta Codex</th>
                    <th className="pb-2 text-right">Imagens</th>
                    <th className="pb-2 text-right">Tokens</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {porProjeto.map((p) => (
                    <tr key={p.projectId}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{p.projectName}</td>
                      <td className="py-2" style={{ color: "var(--muted)" }}>{p.ownerLabel}</td>
                      <td className="py-2 text-xs" style={{ color: "var(--muted)" }}>{contas(p.codexAccounts)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(p.imagens)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(p.tokens)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum projeto com imagem do robô hoje ainda.</p>
          )}
        </Panel>
      </div>
    </section>
  );
}
