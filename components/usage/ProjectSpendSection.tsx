import { Kicker, Panel } from "@/components/hud";
import type { OwnerSpendRow, ProjectSpendRow } from "@/lib/codex-usage-report";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const pct = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const contas = (c: string[]) => (c.length ? c.join(", ") : "—");

// "Quem esta gastando" por DONO DE PROJETO - pedido do dono, 2026-09-03: nao
// precisa de conta Codex separada por pessoa pra isso (ver CodexUsageSection
// acima, que so separa direito depois de todo mundo logar com conta propria).
// Aqui o dado ja existe hoje: toda imagem do robo sabe o projeto, todo projeto
// tem um dono - so um indicio de "quem" (quem gerou fisicamente pode nao ser
// o dono), mas funciona AGORA, sem esperar ninguem trocar de login.
export function ProjectSpendSection({ porDono, porProjeto }: { porDono: OwnerSpendRow[]; porProjeto: ProjectSpendRow[] }) {
  return (
    <section className="mt-10">
      <Kicker>ROBÔ DE IMAGENS — HOJE</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Gasto por pessoa (dono do projeto)</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Quem gerou imagem hoje, pelo dono do projeto. A coluna "Conta Codex" mostra a(s) conta(s) real(is)
        usada(s) — vazio quando o robô ainda não manda essa informação (versão antiga).
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel variant="flat" className="p-5">
          <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por pessoa</h3>
          {porDono.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Dono</th>
                    <th className="pb-2">Conta Codex</th>
                    <th className="pb-2 text-right">Imagens</th>
                    <th className="pb-2 text-right">Tokens</th>
                    <th className="pb-2 text-right">% do dia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {porDono.map((d) => (
                    <tr key={d.ownerLabel}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{d.ownerLabel}</td>
                      <td className="py-2 text-xs" style={{ color: "var(--muted)" }}>{contas(d.codexAccounts)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(d.imagens)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(d.tokens)}</td>
                      <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{pct(d.pct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma imagem do robô hoje ainda.</p>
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
