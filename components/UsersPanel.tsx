"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, UserPlus } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { Button, Input, Select } from "@/components/ui";

type UserRow = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  createdAt: string;
  projects: number;
  teamId: string | null;
};

// Gestao de acessos (apenas admin): criar usuario, trocar senha e papel.
export function UsersPanel({
  users, currentUserId, teams,
}: { users: UserRow[]; currentUserId: string; teams: { id: string; name: string }[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("operador");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function createUser() {
    setCreating(true);
    setMessage(null);
    try {
      const response = await fetch("/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, name, password, role })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao criar usuario.");
      setMessage({ type: "success", text: `Usuario ${data.user.email} criado.` });
      setEmail("");
      setName("");
      setPassword("");
      setRole("operador");
      router.refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao criar usuario." });
    } finally {
      setCreating(false);
    }
  }

  async function resetPassword(userId: string, userEmail: string) {
    const newPassword = window.prompt(`Nova senha para ${userEmail} (minimo 8 caracteres):`);
    if (!newPassword) return;
    setBusyId(userId);
    setMessage(null);
    const response = await fetch(`/api/users/${userId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: newPassword })
    });
    const data = await response.json().catch(() => ({}));
    setBusyId(null);
    setMessage(
      response.ok && data.ok
        ? { type: "success", text: `Senha de ${userEmail} atualizada.` }
        : { type: "error", text: data.error || "Falha ao trocar senha." }
    );
  }

  async function toggleRole(userId: string, currentRole: string) {
    setBusyId(userId);
    setMessage(null);
    const response = await fetch(`/api/users/${userId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: currentRole === "admin" ? "operador" : "admin" })
    });
    const data = await response.json().catch(() => ({}));
    setBusyId(null);
    if (!response.ok || !data.ok) {
      setMessage({ type: "error", text: data.error || "Falha ao alterar papel." });
      return;
    }
    router.refresh();
  }

  async function assignTeam(userId: string, teamId: string) {
    setBusyId(userId);
    setMessage(null);
    const response = await fetch(`/api/users/${userId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ teamId: teamId || null }),
    });
    const data = await response.json().catch(() => ({}));
    setBusyId(null);
    if (!response.ok || !data.ok) {
      setMessage({ type: "error", text: data.error || "Falha ao atribuir time." });
      return;
    }
    router.refresh();
  }

  return (
    <Panel variant="flat" className="p-5">
      {users.filter((u) => !u.teamId).length > 0 && (
        <div
          className="mb-4 rounded-md border px-4 py-3 text-sm"
          style={{ borderColor: "color-mix(in srgb, var(--warn) 40%, transparent)", background: "color-mix(in srgb, var(--warn) 12%, transparent)", color: "var(--warn)" }}
        >
          ⚠️ {users.filter((u) => !u.teamId).length} usuario(s) sem time — os produtos deles NAO serao gerados ate serem atribuidos a um time.
        </div>
      )}
      <div className="mb-4 flex items-center gap-2">
        <UserPlus size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Usuarios e acessos</h2>
      </div>

      <div className="mb-5 grid gap-3 rounded-md border p-4 sm:grid-cols-[2fr_2fr_2fr_1fr_auto]" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
        <Input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="email@empresa.com" type="email" />
        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome (opcional)" />
        <Input value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Senha (min. 8)" type="text" />
        <Select value={role} onChange={(event) => setRole(event.target.value)}>
          <option value="operador">Operador</option>
          <option value="admin">Admin</option>
        </Select>
        <Button onClick={createUser} disabled={creating || !email.trim() || password.length < 8}>
          {creating ? "Criando..." : "Criar acesso"}
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase" style={{ color: "var(--muted)" }}>
            <tr>
              <th className="py-2">E-mail</th>
              <th className="py-2">Nome</th>
              <th className="py-2">Papel</th>
              <th className="py-2">Projetos</th>
              <th className="py-2">Time</th>
              <th className="py-2 text-right">Acoes</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
            {users.map((row) => (
              <tr key={row.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                <td className="py-2.5 font-medium" style={{ color: "var(--ink)" }}>
                  {row.email}
                  {row.id === currentUserId && <span className="ml-2 text-xs" style={{ color: "var(--muted)" }}>(voce)</span>}
                </td>
                <td className="py-2.5" style={{ color: "var(--muted)" }}>{row.name || "-"}</td>
                <td className="py-2.5">
                  <Chip tone={row.role === "admin" ? "info" : "muted"}>{row.role}</Chip>
                </td>
                <td className="py-2.5" style={{ color: "var(--muted)" }}>{row.projects}</td>
                <td className="py-2.5">
                  <Select
                    className="h-8 text-xs"
                    value={row.teamId ?? ""}
                    disabled={busyId === row.id}
                    onChange={(e) => assignTeam(row.id, e.target.value)}
                  >
                    <option value="">— sem time —</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </Select>
                </td>
                <td className="py-2.5 text-right">
                  <div className="inline-flex gap-2">
                    <Button variant="secondary" className="h-8 px-3 text-xs" onClick={() => resetPassword(row.id, row.email)} disabled={busyId === row.id}>
                      <KeyRound size={13} /> Trocar senha
                    </Button>
                    <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => toggleRole(row.id, row.role)} disabled={busyId === row.id || row.id === currentUserId}>
                      {row.role === "admin" ? "Tornar operador" : "Tornar admin"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {message && (
        <p className="mt-3 text-sm font-medium" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</p>
      )}
    </Panel>
  );
}
