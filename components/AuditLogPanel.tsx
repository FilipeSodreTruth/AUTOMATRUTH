import { ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui";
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

const ACTION_LABELS: Record<string, { label: string; tone: string }> = {
  "project.delete": { label: "Excluiu de vez", tone: "text-red-700" },
  "project.trash": { label: "Moveu p/ lixeira", tone: "text-amber-700" },
  "project.untrash": { label: "Restaurou da lixeira", tone: "text-emerald-700" },
  "project.reset": { label: "Resetou produtos", tone: "text-red-700" },
  "project.archive": { label: "Arquivou projeto", tone: "text-amber-700" },
  "project.restore": { label: "Desarquivou projeto", tone: "text-emerald-700" }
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
    <Card className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ShieldAlert size={18} className="text-slate-500" />
        <h2 className="text-base font-semibold">Trilha de auditoria</h2>
      </div>
      <p className="mb-4 text-sm text-slate-600">
        Quem excluiu, arquivou ou restaurou projetos. Use para rastrear projetos que sumiram.
      </p>
      {rows.length === 0 ? (
        <p className="rounded-[10px] bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">
          Nenhuma acao registrada ainda.
        </p>
      ) : (
        <div className="overflow-hidden rounded-[10px] border border-slate-200">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Quando</th>
                <th className="px-3 py-2">Quem</th>
                <th className="px-3 py-2">Acao</th>
                <th className="px-3 py-2">Projeto</th>
                <th className="px-3 py-2">Detalhe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => {
                const meta = ACTION_LABELS[row.action] ?? { label: row.action, tone: "text-slate-700" };
                const detail = describeDetail(row.action, row.detail);
                return (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{shortDate(row.createdAt)}</td>
                    <td className="px-3 py-2 text-slate-700">{row.actorEmail}</td>
                    <td className={`px-3 py-2 font-semibold ${meta.tone}`}>{meta.label}</td>
                    <td className="px-3 py-2 text-slate-700">{row.targetName || row.targetType}</td>
                    <td className="px-3 py-2 text-slate-500">{detail || "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
