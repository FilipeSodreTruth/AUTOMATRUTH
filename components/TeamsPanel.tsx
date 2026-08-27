"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Users2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Chip, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

export type TeamRow = {
  id: string;
  name: string;
  keyEnvVar: string;
  billingEmail: string | null;
  active: boolean;
  keyPresent: boolean;
  members: number;
  quotaBlocked: boolean;
};

// Gestao de times (apenas admin): cada time usa uma conta OpenAI propria, com a
// chave numa env do servidor (o painel mostra so se a env EXISTE, nunca o valor).
//
// A coluna "Conta a recarregar" existe pra responder a pergunta que aparece junto
// com o 🔴 sem credito: QUAL email eu preciso repor? Antes essa relacao (time ->
// conta OpenAI que paga) so existia na cabeca de quem configurou as envs.
export function TeamsPanel({ teams }: { teams: TeamRow[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [keyEnvVar, setKeyEnvVar] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Time com o email em edicao e o texto digitado (null = ninguem editando).
  const [emailEditId, setEmailEditId] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState("");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  // Time aguardando confirmacao de exclusao (ConfirmDialog).
  const [teamToDelete, setTeamToDelete] = useState<TeamRow | null>(null);

  async function createTeam() {
    setCreating(true);
    setMessage(null);
    try {
      const res = await fetch("/api/teams", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, keyEnvVar }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao criar time.");
      setName("");
      setKeyEnvVar("");
      router.refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao criar time." });
    } finally {
      setCreating(false);
    }
  }

  async function patchTeam(id: string, body: Record<string, unknown>) {
    setBusyId(id);
    setMessage(null);
    const res = await fetch(`/api/teams/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setBusyId(null);
    if (!res.ok || !data.ok) {
      setMessage({ type: "error", text: data.error || "Falha ao atualizar time." });
      return;
    }
    router.refresh();
  }

  async function saveBillingEmail(id: string) {
    await patchTeam(id, { billingEmail: emailDraft.trim() });
    setEmailEditId(null);
  }

  async function deleteTeam(id: string) {
    setTeamToDelete(null);
    setBusyId(id);
    setMessage(null);
    const res = await fetch(`/api/teams/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    setBusyId(null);
    if (!res.ok || !data.ok) {
      setMessage({ type: "error", text: data.error || "Falha ao excluir time." });
      return;
    }
    router.refresh();
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-4 flex items-center gap-2">
        <Users2 size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Times e chaves OpenAI</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Cada time usa uma conta OpenAI própria. A chave fica numa env do servidor (ex.: <code>TEAM_1_KEY</code>);
        aqui você cadastra só o NOME da env. O worker roda uma lane por time. Em{" "}
        <strong>Conta a recarregar</strong>, anote o email da conta OpenAI que paga por aquele
        time — é o que você precisa repor quando o crédito acabar.
      </p>

      <div className="mb-5 grid gap-3 rounded-card border p-4 sm:grid-cols-[2fr_2fr_auto]" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do time (ex.: Time 1)" />
        <Input value={keyEnvVar} onChange={(e) => setKeyEnvVar(e.target.value)} placeholder="Env da chave (ex.: TEAM_1_KEY)" />
        <Button onClick={createTeam} disabled={creating || !name.trim() || !keyEnvVar.trim()}>
          {creating ? "Criando..." : "Criar time"}
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase" style={{ color: "var(--muted)" }}>
            <tr>
              <th className="py-2">Nome</th>
              <th className="py-2">Env da chave</th>
              <th className="py-2">Chave no servidor</th>
              <th className="py-2">Crédito OpenAI</th>
              <th className="py-2">Conta a recarregar</th>
              <th className="py-2">Membros</th>
              <th className="py-2 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
            {teams.map((t) => (
              <tr key={t.id} className="border-t" style={{ borderColor: "var(--line)", opacity: t.active ? 1 : 0.5 }}>
                <td className="py-2.5 font-medium" style={{ color: "var(--ink)" }}>{t.name}</td>
                <td className="py-2.5 text-xs" style={{ color: "var(--muted)" }}><code className="font-mono">{t.keyEnvVar}</code></td>
                <td className="py-2.5">
                  {t.keyPresent
                    ? <Chip tone="ok">✓ presente</Chip>
                    : <Chip tone="danger">✗ ausente</Chip>}
                </td>
                <td className="py-2.5">
                  {t.quotaBlocked
                    ? <Chip tone="danger">🔴 sem crédito</Chip>
                    : <Chip tone="ok">✓ ok</Chip>}
                </td>
                <td className="py-2.5">
                  {emailEditId === t.id ? (
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={emailDraft}
                        onChange={(e) => setEmailDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void saveBillingEmail(t.id);
                          if (e.key === "Escape") setEmailEditId(null);
                        }}
                        placeholder="conta@truthcommerce.com.br"
                        className="h-8 w-56 text-xs"
                        autoFocus
                      />
                      <Button variant="secondary" className="h-8 px-2 text-xs" disabled={busyId === t.id}
                        onClick={() => void saveBillingEmail(t.id)}>Salvar</Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setEmailEditId(t.id); setEmailDraft(t.billingEmail || ""); }}
                      className="text-left text-xs hover:underline"
                      style={{ color: t.billingEmail ? "var(--ink)" : "var(--muted)" }}
                    >
                      {t.billingEmail || "definir email"}
                    </button>
                  )}
                </td>
                <td className="py-2.5" style={{ color: "var(--muted)" }}>{t.members}</td>
                <td className="py-2.5 text-right">
                  <div className="inline-flex gap-2">
                    <Button variant="ghost" className="h-8 px-3 text-xs" disabled={busyId === t.id}
                      onClick={() => patchTeam(t.id, { active: !t.active })}>
                      {t.active ? "Desativar" : "Ativar"}
                    </Button>
                    <Button variant="ghost" className="h-8 px-3 text-xs" style={{ color: "var(--danger)" }} disabled={busyId === t.id}
                      onClick={() => setTeamToDelete(t)}>
                      <Trash2 size={13} /> Excluir
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {!teams.length && (
              <tr><td colSpan={7} className="py-4 text-center" style={{ color: "var(--muted)" }}>Nenhum time ainda.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {message && (
        <p className="mt-3 text-sm font-medium" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</p>
      )}
      <ConfirmDialog
        open={teamToDelete !== null}
        title="Excluir time"
        tone="danger"
        description={<>Excluir o time <b>&quot;{teamToDelete?.name}&quot;</b>? Os usuários desse time ficarão sem time (não serão gerados até você atribuí-los a outro time).</>}
        confirmLabel="Excluir time"
        onConfirm={() => teamToDelete && deleteTeam(teamToDelete.id)}
        onCancel={() => setTeamToDelete(null)}
      />
    </Panel>
  );
}
