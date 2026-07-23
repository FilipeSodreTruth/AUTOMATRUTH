"use client";

import { useRouter } from "next/navigation";

// Dropdown para escolher QUALQUER usuario (nao so os do topo). Navega mantendo o
// periodo atual. "Todos" limpa o filtro.
export function UserFilter({
  users,
  selected,
  period
}: {
  users: Array<{ email: string; finalized: number }>;
  selected: string | null;
  period: string;
}) {
  const router = useRouter();
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <span style={{ color: "var(--muted)" }}>Usuário</span>
      <select
        value={selected ?? ""}
        onChange={(e) => {
          const u = e.target.value;
          router.push(`/relatorios?period=${period}${u ? `&user=${encodeURIComponent(u)}` : ""}`);
        }}
        className="h-9 rounded-md border px-2 text-sm"
        style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
      >
        <option value="">Todos os usuários</option>
        {users.map((u) => (
          <option key={u.email} value={u.email}>
            {u.email} ({u.finalized})
          </option>
        ))}
      </select>
    </label>
  );
}
