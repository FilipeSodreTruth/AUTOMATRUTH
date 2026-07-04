import { ShieldAlert } from "lucide-react";
import { Panel } from "@/components/hud";
import { shortDate } from "@/lib/utils";
import { fromJsonString } from "@/lib/json";

type AuditRow = {
  id: string;
  action: string;
  actorEmail: string;
  targetType: string;
  targetName: string | null;
  detail: string | null;
  createdAt: string;
};

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  "project.delete": { label: "Excluiu de vez", color: "var(--danger)" },
  "project.trash": { label: "Moveu p/ lixeira", color: "var(--warn)" },
  "project.untrash": { label: "Restaurou da lixeira", color: "var(--ok)" },
  "project.reset": { label: "Resetou produtos", color: "var(--danger)" },
  "project.archive": { label: "Arquivou projeto", color: "var(--warn)" },
  "project.restore": { label: "Desarquivou projeto", color: "var(--ok)" }
};

function describeDetail(action: string, detail: string | null) {
  if (!detail) return null;
  const parsed = fromJsonString<Record<string, unknown>>(detail, {});
  if ((action === "project.delete" || action === "project.reset") && typeof parsed.deletedProducts === "number") {
    return `${parsed.deletedProducts} produto(s) apagado(s)`;
  }
  return null;
}

export function AuditLogPanel({ rows }: { rows: AuditRow[] }) {
  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ShieldAlert size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Trilha de auditoria</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Quem excluiu, arquivou ou restaurou projetos. Use para rastrear projetos que sumiram.
      </p>
      {rows.length === 0 ? (
        <p className="rounded-[10px] px-3 py-6 text-center text-sm" style={{ background: "var(--bg)", color: "var(--muted)" }}>
          Nenhuma acao registrada ainda.
        </p>
      ) : (
        <div className="overflow-hidden rounded-[10px] border" style={{ borderColor: "var(--line)" }}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--muted)" }}>
                <tr>
                  <th className="px-3 py-2">Quando</th>
                  <th className="px-3 py-2">Quem</th>
                  <th className="px-3 py-2">Acao</th>
                  <th className="px-3 py-2">Projeto</th>
                  <th className="px-3 py-2">Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
                {rows.map((row) => {
                  const meta = ACTION_LABELS[row.action] ?? { label: row.action, color: "var(--ink)" };
                  const detail = describeDetail(row.action, row.detail);
                  return (
                    <tr key={row.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                      <td className="whitespace-nowrap px-3 py-2" style={{ color: "var(--muted)" }}>{shortDate(row.createdAt)}</td>
                      <td className="px-3 py-2" style={{ color: "var(--ink)" }}>{row.actorEmail}</td>
                      <td className="px-3 py-2 font-semibold" style={{ color: meta.color }}>{meta.label}</td>
                      <td className="px-3 py-2" style={{ color: "var(--ink)" }}>{row.targetName || row.targetType}</td>
                      <td className="px-3 py-2" style={{ color: "var(--muted)" }}>{detail || "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  );
}
