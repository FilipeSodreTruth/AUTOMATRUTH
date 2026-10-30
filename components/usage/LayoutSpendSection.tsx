import { Chip, Kicker, Panel, StatTile } from "@/components/hud";
import type { LayoutResumo } from "@/lib/codex-layout-report";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const M = (n: number) => (n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "M";
const quando = (d: Date | null) =>
  d
    ? new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })
    : "—";

// Mesma faixa do CodexUsageSection: a janela e a mesma assinatura.
function tomPercent(p: number | null) {
  if (p === null) return "muted" as const;
  if (p >= 85) return "danger" as const;
  if (p >= 60) return "warn" as const;
  return "ok" as const;
}

// Consumo do agente de LAYOUT Nuvemshop, que roda no PC de quem faz layout e
// manda o resumo da semana pra /api/codex/layout-spend. Nao tem custo em R$: o
// Codex e assinatura, e o que aperta e a JANELA SEMANAL - que e COMPARTILHADA
// (o time inteiro usa duas contas). Por isso a tela agrupa por conta primeiro:
// a pergunta util nao e "quanto essa conta gastou" e sim "quem drenou a conta".
export function LayoutSpendSection({ resumo }: { resumo: LayoutResumo }) {
  if (!resumo.contas.length) {
    return (
      <section className="mt-10">
        <Kicker>LAYOUT NUVEMSHOP</Kicker>
        <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Consumo da semana</h2>
        <Panel className="mt-4 p-6">
          <p className="text-sm" style={{ color: "var(--muted)" }}>
            Nenhuma máquina reportou consumo da janela atual ainda. Relatórios da semana encerrada
            são ocultados após o reset; cada PC envia um resumo quando abre o atalho. Se nada aparece, confira se{" "}
            <code style={{ color: "var(--ink)" }}>~/.codex/gasto-webhook.txt</code> aponta para{" "}
            <code style={{ color: "var(--ink)" }}>/api/codex/layout-spend</code> e traz o segredo na
            segunda linha.
          </p>
        </Panel>
      </section>
    );
  }

  return (
    <section className="mt-10">
      <Kicker>LAYOUT NUVEMSHOP</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Consumo da semana</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Semana da assinatura iniciada em {quando(resumo.semanaInicio)}. As contas do Codex são{" "}
        <strong>compartilhadas</strong> pelo time — a porcentagem é da conta inteira, não de uma
        máquina. Ela inclui todos os usos nessa conta; os tokens abaixo são apenas do agente de
        layout, separados por máquina e loja.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <StatTile label="Tokens na semana" value={M(resumo.totalTokens)} />
        <StatTile label="Sessões" value={fmt(resumo.totalSessoes)} />
        <StatTile label="Lojas tocadas" value={fmt(resumo.totalLojas)} />
      </div>

      <div className="mt-6 space-y-6">
        {resumo.contas.map((conta) => (
          <Panel key={conta.conta} className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>{conta.conta}</p>
                <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>
                  {M(conta.tokens)} tokens · {fmt(conta.sessoes)} sessões · reseta {quando(conta.resetaEm)}
                </p>
              </div>
              <Chip tone={tomPercent(conta.usadoPercent)} title="Porcentagem da janela semanal já consumida NA CONTA inteira">
                {conta.janelaEstimada
                  ? "janela estimada"
                  : conta.usadoPercent === null
                  ? "janela desconhecida"
                  : `${conta.usadoPercent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% da semana`}
              </Chip>
            </div>

            <div className="mt-4 space-y-4">
              {conta.maquinas.map((m) => (
                <div key={m.maquina} className="border-t pt-3" style={{ borderColor: "var(--line)" }}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium" style={{ color: "var(--ink)" }}>
                      {m.maquina}
                      {m.usuario && (
                        <span className="ml-2 text-xs font-normal" style={{ color: "var(--muted)" }}>({m.usuario})</span>
                      )}
                    </p>
                    <p className="text-xs tabular-nums" style={{ color: "var(--muted)" }}>
                      {M(m.tokens)} · {fmt(m.sessoes)} sessões · último envio {quando(m.ultimoEnvio)}
                    </p>
                  </div>

                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[420px] text-sm">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-[.12em]" style={{ color: "var(--muted)" }}>
                          <th className="py-1 pr-3 font-medium">Loja</th>
                          <th className="py-1 pr-3 text-right font-medium">Tokens</th>
                          <th className="py-1 pr-3 text-right font-medium">Sessões</th>
                          <th className="py-1 pr-3 text-right font-medium">Turnos</th>
                          <th className="py-1 text-right font-medium">Inchadas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.lojas.map((l) => (
                          <tr key={l.loja} className="border-t" style={{ borderColor: "var(--line)" }}>
                            <td className="py-1.5 pr-3" style={{ color: "var(--ink)" }}>{l.loja}</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums" style={{ color: "var(--ink)" }}>{M(l.tokens)}</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(l.sessoes)}</td>
                            <td className="py-1.5 pr-3 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(l.turnos)}</td>
                            <td className="py-1.5 text-right tabular-nums" style={{ color: l.inchadas ? "var(--warn)" : "var(--muted)" }}>
                              {fmt(l.inchadas)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        ))}
      </div>

      <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
        "Inchadas" são sessões acima de 250 mil tokens por turno — sessão longa reenvia o contexto
        inteiro a cada mensagem. O caminho é encerrar e abrir outra, não trocar de modelo.
      </p>
    </section>
  );
}
