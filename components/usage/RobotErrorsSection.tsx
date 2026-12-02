import { Kicker, Panel, StatTile } from "@/components/hud";
import { ROBOT_ERROR_KIND_LABEL, type RobotErrorKind } from "@/lib/robot-error-report";

export type RobotErrorRow = {
  id: string;
  createdAt: Date;
  kind: string;
  httpStatus: number | null;
  projectName: string | null;
  productName: string | null;
  operatorEmail: string | null;
  slot: string | null;
  sistema: string | null;
  perfil: string | null;
  codexVersao: string | null;
  codexConta: string | null;
  modelo: string | null;
  subreason: string | null;
  texto: string;
};

const quando = (d: Date) =>
  new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const rotulo = (kind: string) => ROBOT_ERROR_KIND_LABEL[kind as RobotErrorKind] || kind;

// Erros que o robô de fotos (PC do operador) envia ao app desde 2026-12-02.
// Antes só existiam no terminal de quem rodava o robô.
export function RobotErrorsSection({ rows, dias }: { rows: RobotErrorRow[]; dias: number }) {
  const porTipo = new Map<string, number>();
  for (const r of rows) porTipo.set(r.kind, (porTipo.get(r.kind) || 0) + 1);
  const windows = rows.filter((r) => r.sistema?.startsWith("win32")).length;
  return (
    <section>
      <Kicker>ROBÔ DE IMAGENS — FALHAS</Kicker>
      <h2 className="mt-1 text-xl font-bold" style={{ color: "var(--ink)" }}>Erros do robô nos últimos {dias} dias</h2>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        Cada falha que o robô encontra no PC do operador é enviada para cá: geração, download de referência ou envio da foto.
        Login, tokens e prompt não são enviados. Robôs com versão anterior a 02/12 não aparecem aqui: eles atualizam sozinhos ao reabrir.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <StatTile label="Falhas no período" value={rows.length.toLocaleString("pt-BR")} showcase />
        <StatTile label="No Windows" value={windows.toLocaleString("pt-BR")} showcase />
        <StatTile label="Tipos diferentes" value={porTipo.size.toLocaleString("pt-BR")} showcase />
      </div>

      {porTipo.size > 0 && (
        <Panel variant="flat" className="mt-6 p-5">
          <h3 className="mb-3 text-base font-semibold" style={{ color: "var(--ink)" }}>Por tipo</h3>
          <ul className="grid gap-1 text-sm" style={{ color: "var(--ink)" }}>
            {[...porTipo.entries()].sort((a, b) => b[1] - a[1]).map(([kind, n]) => (
              <li key={kind}>{rotulo(kind)}: <strong>{n.toLocaleString("pt-BR")}</strong></li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel variant="flat" className="mt-6 p-5">
        <h3 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Últimas falhas</h3>
        {rows.length ? (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                <tr>
                  <th className="pb-2 pr-3">Quando</th>
                  <th className="pb-2 pr-3">Tipo</th>
                  <th className="pb-2 pr-3">Projeto / produto</th>
                  <th className="pb-2 pr-3">PC</th>
                  <th className="pb-2 pr-3">Codex</th>
                  <th className="pb-2">Mensagem</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b align-top" style={{ borderColor: "var(--line)", color: "var(--ink)" }}>
                    <td className="py-2 pr-3 whitespace-nowrap">{quando(r.createdAt)}</td>
                    <td className="py-2 pr-3">
                      <div className="font-semibold">{rotulo(r.kind)}</div>
                      <div className="text-xs" style={{ color: "var(--muted)" }}>
                        {[r.httpStatus ? `HTTP ${r.httpStatus}` : null, r.subreason].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <div>{r.projectName || "—"}</div>
                      <div className="text-xs" style={{ color: "var(--muted)" }}>{[r.productName, r.slot].filter(Boolean).join(" · ") || "—"}</div>
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      <div>{r.sistema || "—"}</div>
                      <div style={{ color: "var(--muted)" }}>{r.operatorEmail || "—"}</div>
                      <div style={{ color: "var(--muted)" }}>perfil {r.perfil || "—"}</div>
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      <div>{r.codexVersao || "—"}</div>
                      <div style={{ color: "var(--muted)" }}>{r.modelo || "—"}</div>
                      <div style={{ color: "var(--muted)" }}>{r.codexConta || "—"}</div>
                    </td>
                    <td className="py-2 text-xs">
                      <details>
                        <summary className="cursor-pointer">{r.texto.split("\n")[0].slice(0, 140)}</summary>
                        <pre className="mt-2 whitespace-pre-wrap break-words" style={{ color: "var(--muted)" }}>{r.texto}</pre>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma falha enviada pelo robô no período.</p>
        )}
      </Panel>
    </section>
  );
}
