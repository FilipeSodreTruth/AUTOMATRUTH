import { Chip, Kicker, Panel, StatTile } from "@/components/hud";
import type { Tone } from "@/lib/hud";
import type { CodexDailyVolume, CodexUsageEstado, CodexUsageRow } from "@/lib/codex-usage-report";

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
// Linhas com identidadeReal=false sao PALPITE (login do app, pode ser uma entre
// varias pessoas que compartilham a mesma conta Codex sem o app saber) - a coluna
// "Conta" avisa isso explicitamente por linha em vez de tentar adivinhar/agrupar
// (a tentativa anterior de agrupar por resetsAt deu errado, ver lib/codex-usage-report.ts).
export function CodexUsageSection({ rows, dailyVolume }: { rows: CodexUsageRow[]; dailyVolume: CodexDailyVolume[] }) {
  const hoje = dailyVolume.at(-1);
  const total7d = dailyVolume.reduce(
    (acc, d) => ({ imagens: acc.imagens + d.imagens, tokens: acc.tokens + d.tokens }),
    { imagens: 0, tokens: 0 }
  );
  const semIdentidadeReal = rows.some((r) => !r.identidadeReal);

  return (
    <section className="mt-10">
      <Kicker>ROBÔ DE IMAGENS — JANELA DO CODEX</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Limite semanal por conta</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Codex é assinatura (R$0 por imagem) — o que importa aqui é a JANELA de uso, não custo. Cada conta
        real tem seu próprio teto semanal; estourar trava a geração até o próximo reset.
      </p>
      {semIdentidadeReal && (
        <p className="mt-1 text-xs" style={{ color: "var(--warn)" }}>
          Linhas marcadas "palpite" ainda mostram o login do app, não a conta Codex de verdade — várias
          pessoas podem compartilhar a mesma conta sem aparecer juntas aqui. Atualize o robô (puxe o código
          mais recente) e gere pelo menos 1 imagem: a partir daí a linha some sozinha, já fundida na conta real.
        </p>
      )}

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
                      <td className="py-2 font-medium">
                        {r.identidadeReal ? (
                          <span style={{ color: "var(--ink)" }}>{r.email}</span>
                        ) : (
                          // Nunca no mesmo estilo de conta real: isto NAO veio do robo,
                          // e o login do app so pra dar quem contatar pra atualizar.
                          <span className="italic" style={{ color: "var(--muted)" }}>
                            login do app: {r.appLoginEmail || r.id}
                          </span>
                        )}
                        {!r.identidadeReal && (
                          <span className="ml-1.5 rounded px-1 py-0.5 text-[10px] font-normal not-italic uppercase" style={{ color: "var(--warn)", background: "color-mix(in srgb, var(--warn) 12%, transparent)" }}>
                            palpite
                          </span>
                        )}
                      </td>
                      <td className="py-2" style={{ color: "var(--muted)" }}>{r.planType || "—"}</td>
                      <td className="py-2 text-right" style={{ color: "var(--muted)" }}>{janela(r.primaryWindowMin)}</td>
                      <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{pct(r.primaryPercent)}</td>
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
