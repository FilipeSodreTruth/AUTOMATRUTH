import { Chip, Kicker, Panel, StatTile } from "@/components/hud";
import type { Tone } from "@/lib/hud";
import type { CodexDailyVolume, CodexUsageEstado, CodexUsageRow } from "@/lib/codex-usage-report";
import { BRT_MS } from "@/lib/semana";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const quando = (d: Date | null) =>
  d ? new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "—";
const janela = (min: number | null) => (min === 10080 ? "semanal" : min === 300 ? "5h" : min ? `${min}min` : "—");

const ESTADO: Record<CodexUsageEstado, { tone: Tone; label: string }> = {
  ok: { tone: "ok", label: "ok" },
  atencao: { tone: "warn", label: "atenção" },
  critico: { tone: "danger", label: "perto do limite" },
};

// So SINALIZA janela de limite (rate limit da assinatura ChatGPT) - nao e custo
// em R$, o Codex e assinatura. Ver comentario no topo de app/usage/page.tsx: o
// bloco de tokens saiu daqui em 2026-08 porque "medir token de algo gratuito nao
// gera decisao". Voltou em 2026-09-03 por um motivo DIFERENTE: nao e o gasto em
// R$ que importa, e a janela SEMANAL da assinatura - estourar trava o robo ate o
// proximo reset, e um operador quase fechou 100% da semana num unico dia.
//
// So mostra linha com conta Codex REAL confirmada pelo robo (buildCodexUsageRows
// ja filtra) - pedido do dono, 2026-09-04: o time so tem 5 contas Codex de
// verdade, entao o fallback de login do app so confundia (parecia mais uma
// conta real sem ser). Robo que ainda nao manda identidade real fica de fora
// ate ser reaberto.
export function CodexUsageSection({ rows, dailyVolume }: { rows: CodexUsageRow[]; dailyVolume: CodexDailyVolume[] }) {
  const hojeDia = new Date(Date.now() - BRT_MS).toISOString().slice(0, 10);
  const hoje = dailyVolume.find((d) => d.day === hojeDia);
  const total7d = dailyVolume.reduce(
    (acc, d) => ({ imagens: acc.imagens + d.imagens, tokens: acc.tokens + d.tokens }),
    { imagens: 0, tokens: 0 }
  );

  return (
    <section className="mt-10">
      <Kicker>ROBÔ DE IMAGENS — JANELA DO CODEX</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Limite semanal por conta</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Codex é assinatura (R$0 por imagem) — o que importa aqui é a JANELA de uso, não custo. Cada conta
        real tem seu próprio teto semanal; estourar trava a geração até o próximo reset. O percentual
        inclui todos os usos da conta: robô de imagens, agente de layout, Codex interativo e outros
        dispositivos conectados. Se o snapshot for de uma janela que já resetou, o percentual fica em branco
        até chegar uma leitura nova — o valor antigo não representa a semana atual.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <StatTile label="Imagens do robô hoje" value={fmt(hoje?.imagens ?? 0)} sub={`${fmt(hoje?.tokens ?? 0)} tokens`} showcase />
        <StatTile label="Imagens do robô (7 dias)" value={fmt(total7d.imagens)} sub={`${fmt(total7d.tokens)} tokens`} showcase />
        <StatTile
          label="Contas perto do limite"
          value={fmt(rows.filter((r) => r.estado !== "ok").length)}
          sub={`de ${fmt(rows.length)} linha(s)`}
          showcase
          accent={rows.some((r) => r.estado === "critico")}
        />
      </div>

      <Panel variant="flat" className="mt-6 p-5">
        <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por conta</h3>
        {rows.length ? (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                <tr>
                  <th className="pb-2">Conta</th>
                  <th className="pb-2">Plano</th>
                  <th className="pb-2 text-right">Janela</th>
                  <th className="pb-2 text-right">Usado</th>
                  <th className="pb-2">Reseta em</th>
                  <th className="pb-2">Atualizado</th>
                  <th className="pb-2">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]">
                {rows.map((r) => {
                  const estado = ESTADO[r.estado];
                  return (
                    <tr key={r.id}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.email}</td>
                      <td className="py-2" style={{ color: "var(--muted)" }}>{r.planType || "—"}</td>
                      <td className="py-2 text-right" style={{ color: "var(--muted)" }}>{janela(r.primaryWindowMin)}</td>
                      <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>
                        {pct(r.primaryPercent)}
                        {r.snapshotExpirado && (
                          <span className="block text-xs font-normal" style={{ color: "var(--muted)" }}>aguardando leitura da semana nova</span>
                        )}
                      </td>
                      <td className="py-2 tabular-nums text-xs" style={{ color: "var(--muted)" }}>{quando(r.primaryResetsAt)}</td>
                      <td className="py-2 tabular-nums text-xs" style={{ color: "var(--muted)" }}>{quando(r.updatedAt)}</td>
                      <td className="py-2"><Chip tone={estado.tone}>{estado.label}</Chip></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma conta rodou o robô de imagens ainda.</p>
        )}
      </Panel>
    </section>
  );
}
