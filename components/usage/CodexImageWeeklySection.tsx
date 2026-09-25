import { Kicker, Panel, StatTile } from "@/components/hud";
import type { CodexWeeklyOperatorSpend } from "@/lib/codex-usage-report";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const pct = (n: number | null) => n === null ? "—" : `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const quando = (d: Date | null) => d
  ? new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })
  : "—";

export function CodexImageWeeklySection({ resumo }: {
  resumo: { rows: CodexWeeklyOperatorSpend[]; imagens: number; tokens: number };
}) {
  return (
    <section className="mt-10">
      <Kicker>ROBÔ DE IMAGENS — SEMANA DA ASSINATURA</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Uso por pessoa e conta Codex</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Cada execução salva os tokens da sessão, o usuário que emitiu o token do robô e o percentual semanal observado após a geração.
        Se o pacote do robô for compartilhado, a pessoa mostrada é quem emitiu o token. Os tokens são daquela execução; o percentual é da conta compartilhada e também pode subir por layout ou outro uso simultâneo.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <StatTile label="Fotos nesta semana" value={fmt(resumo.imagens)} showcase />
        <StatTile label="Tokens consumidos pelo robô" value={fmt(resumo.tokens)} showcase />
      </div>

      <Panel variant="flat" className="mt-6 p-5">
        <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por operador e conta</h3>
        {resumo.rows.length ? (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                <tr>
                  <th className="pb-2">Operador</th>
                  <th className="pb-2">Conta Codex</th>
                  <th className="pb-2 text-right">Fotos</th>
                  <th className="pb-2 text-right">Execuções</th>
                  <th className="pb-2 text-right">Tokens atribuídos</th>
                  <th className="pb-2 text-right">Parte dos tokens do robô</th>
                  <th className="pb-2 text-right">Uso semanal da conta</th>
                  <th className="pb-2">Observado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]">
                {resumo.rows.map((row) => (
                  <tr key={`${row.operatorId || "sem-operador"}:${row.codexAccountEmail || "sem-conta"}`}>
                    <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{row.operatorLabel}</td>
                    <td className="py-2 text-xs" style={{ color: "var(--muted)" }}>{row.codexAccountEmail || "—"}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(row.imagens)}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(row.execucoes)}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(row.tokens)}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>
                      {pct(resumo.tokens ? row.tokens / resumo.tokens * 100 : 0)}
                    </td>
                    <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{pct(row.weeklyUsedPercent)}</td>
                    <td className="py-2 tabular-nums text-xs" style={{ color: "var(--muted)" }}>{quando(row.observedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma foto registrada nesta janela semanal.</p>
        )}
      </Panel>
    </section>
  );
}
