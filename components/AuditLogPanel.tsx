"use client";

import { useState } from "react";
import { ChevronDown, ShieldAlert } from "lucide-react";
import { Panel } from "@/components/hud";
import { shortDate } from "@/lib/utils";
import { fromJsonString } from "@/lib/json";

// Quantas linhas aparecem antes de precisar clicar em "Ver mais".
const COLLAPSED_ROWS = 8;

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
  "project.restore": { label: "Desarquivou projeto", color: "var(--ok)" },
  "project.photo-export-requirement": { label: "Alterou exigência de fotos", color: "var(--info)" }
};

function describeDetail(action: string, detail: string | null) {
  if (!detail) return null;
  const parsed = fromJsonString<Record<string, unknown>>(detail, {});
  if ((action === "project.delete" || action === "project.reset") && typeof parsed.deletedProducts === "number") {
    return `${parsed.deletedProducts} produto(s) apagado(s)`;
  }
  if (action === "project.photo-export-requirement" && typeof parsed.requiresFullImageSetAfter === "boolean") {
    return parsed.requiresFullImageSetAfter ? "Voltou a exigir fotos completas" : "Liberou exportação com fotos atuais";
  }
  return null;
}

export function AuditLogPanel({ rows }: { rows: AuditRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const hasMore = rows.length > COLLAPSED_ROWS;
  const visible = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ShieldAlert size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Trilha de auditoria</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Quem excluiu, arquivou, restaurou ou alterou a exigência de fotos dos projetos.
      </p>
      {rows.length === 0 ? (
        <p className="rounded-card px-3 py-6 text-center text-sm" style={{ background: "var(--bg)", color: "var(--muted)" }}>
          Nenhuma ação registrada ainda.
        </p>
      ) : (
        <div className="overflow-hidden rounded-card border" style={{ borderColor: "var(--line)" }}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--muted)" }}>
                <tr>
                  <th className="px-3 py-2">Quando</th>
                  <th className="px-3 py-2">Quem</th>
                  <th className="px-3 py-2">Ação</th>
                  <th className="px-3 py-2">Projeto</th>
                  <th className="px-3 py-2">Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
                {visible.map((row) => {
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
          {hasMore && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="focus-ring flex w-full items-center justify-center gap-1.5 border-t px-3 py-2.5 text-sm font-medium transition hover:bg-[color:var(--bg)]"
              style={{ borderColor: "var(--line)", color: "var(--muted)" }}
            >
              <ChevronDown size={15} className={expanded ? "rotate-180 transition-transform" : "transition-transform"} />
              {expanded ? "Ver menos" : `Ver mais ${rows.length - COLLAPSED_ROWS} registro(s)`}
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}
