"use client";

import { useEffect, useState } from "react";
import { Loader2, Trash2, UserPlus, Users } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Select } from "@/components/ui";

type Collaborator = { userId: string; name: string | null; email: string; addedAt: string };
type Addable = { userId: string; name: string | null; email: string };

export function ShareProjectPanel({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [addable, setAddable] = useState<Addable[]>([]);
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/collaborators`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao carregar colaboradores.");
      setCollaborators(data.collaborators);
      setAddable(data.addable);
      setSelected(data.addable[0]?.userId ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar colaboradores.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function addCollaborator() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/collaborators`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: selected })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao adicionar colaborador.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao adicionar colaborador.");
    } finally {
      setBusy(false);
    }
  }

  async function removeCollaborator(userId: string, label: string) {
    if (!window.confirm(`Remover "${label}" do projeto "${projectName}"? A pessoa perde o acesso na hora.`)) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/collaborators/${userId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Falha ao remover colaborador.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao remover colaborador.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <Users size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Compartilhar "{projectName}"</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Colaborador tem acesso igual ao dono - produtos, precificação, exportação, tudo.
      </p>

      {loading ? (
        <Loader2 size={18} className="animate-spin" style={{ color: "var(--muted)" }} />
      ) : (
        <>
          {collaborators.length === 0 ? (
            <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>Nenhum colaborador ainda.</p>
          ) : (
            <ul className="mb-4 space-y-2">
              {collaborators.map((c) => (
                <li key={c.userId} className="flex items-center justify-between gap-2 text-sm">
                  <span style={{ color: "var(--ink)" }}>{c.name || c.email}</span>
                  <Button
                    variant="ghost"
                    className="px-2 py-1"
                    style={{ color: "var(--danger)" }}
                    onClick={() => removeCollaborator(c.userId, c.name || c.email)}
                    disabled={busy}
                  >
                    <Trash2 size={14} /> Remover
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {addable.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum operador disponível pra adicionar.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Select value={selected} onChange={(e) => setSelected(e.target.value)} className="max-w-xs">
                {addable.map((a) => (
                  <option key={a.userId} value={a.userId}>{a.name || a.email}</option>
                ))}
              </Select>
              <Button onClick={addCollaborator} disabled={busy || !selected}>
                <UserPlus size={15} /> Adicionar
              </Button>
            </div>
          )}
        </>
      )}
      {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
    </Panel>
  );
}
