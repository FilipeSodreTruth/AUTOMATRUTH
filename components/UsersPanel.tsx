"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, UserPlus } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";

type UserRow = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  createdAt: string;
  projects: number;
};

// Gestao de acessos (apenas admin): criar usuario, trocar senha e papel.
export function UsersPanel({ users, currentUserId }: { users: UserRow[]; currentUserId: string }) {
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

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-2">
        <UserPlus size={18} />
        <h2 className="text-base font-semibold">Usuarios e acessos</h2>
      </div>

      <div className="mb-5 grid gap-3 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 sm:grid-cols-[2fr_2fr_2fr_1fr_auto]">
        <Input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="email@empresa.com" type="email" />
        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome (opcional)" />
        <Input value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Senha (min. 8)" type="text" />
        <select
          className="h-10 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-sm"
          value={role}
          onChange={(event) => setRole(event.target.value)}
        >
          <option value="operador">Operador</option>
          <option value="admin">Admin</option>
        </select>
        <Button onClick={createUser} disabled={creating || !email.trim() || password.length < 8}>
          {creating ? "Criando..." : "Criar acesso"}
        </Button>
      </div>

      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-slate-500 dark:text-slate-400">
          <tr>
            <th className="py-2">E-mail</th>
            <th className="py-2">Nome</th>
            <th className="py-2">Papel</th>
            <th className="py-2">Projetos</th>
            <th className="py-2 text-right">Acoes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {users.map((row) => (
            <tr key={row.id}>
              <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">
                {row.email}
                {row.id === currentUserId && <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">(voce)</span>}
              </td>
              <td className="py-2.5 text-slate-600 dark:text-slate-300">{row.name || "-"}</td>
              <td className="py-2.5">
                <span className={row.role === "admin" ? "rounded-full bg-slate-900 px-2.5 py-1 text-xs font-bold text-white" : "rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300"}>
                  {row.role}
                </span>
              </td>
              <td className="py-2.5 text-slate-600 dark:text-slate-300">{row.projects}</td>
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
      {message && (
        <p className={message.type === "error" ? "mt-3 text-sm font-medium text-red-700" : "mt-3 text-sm font-medium text-emerald-700"}>{message.text}</p>
      )}
    </Card>
  );
}
