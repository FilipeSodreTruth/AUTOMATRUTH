"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, PackagePlus, UserPlus } from "lucide-react";
import { Chip, Panel, StatTile } from "@/components/hud";
import { Button, Input, Select, Textarea } from "@/components/ui";
import type { Tone } from "@/lib/hud";
import { money, parseBrazilianNumber, shortDate } from "@/lib/utils";

export type ClienteUsage = {
  state: "ativa" | "grace" | "bloqueada";
  totalCredits: number;
  consumed: number;
  balance: number;
  reserved: number;
  importAvailable: number;
  validUntil: string | null;
  graceUntil: string | null;
};

export type ClienteRow = {
  id: string;
  name: string;
  notes: string | null;
  suspended: boolean;
  createdAt: string;
  usage: ClienteUsage | null;
  users: { id: string; email: string; name: string | null; teamName: string | null }[];
  grants: {
    id: string;
    credits: number;
    accessDays: number;
    amountBrl: number | null;
    grantedByEmail: string;
    note: string | null;
    createdAt: string;
  }[];
  consumptions: {
    id: string;
    productName: string | null;
    projectName: string | null;
    userEmail: string | null;
    createdAt: string;
  }[];
};

// Pacotes de prateleira: os botoes SO preenchem os campos (o admin ainda revisa
// e confirma), entao vender o combo padrao nao vira um caminho separado no codigo.
const PRESETS = [{ label: "Plano 100 · 30 dias", credits: 100, accessDays: 30 }];

const ESTADO: Record<ClienteUsage["state"], { tone: Tone; label: string }> = {
  ativa: { tone: "ok", label: "ativa" },
  grace: { tone: "warn", label: "carência" },
  bloqueada: { tone: "danger", label: "bloqueada" },
};

type Message = { type: "success" | "error"; text: string } | null;

const fmt = (n: number) => n.toLocaleString("pt-BR");

function Feedback({ message }: { message: Message }) {
  if (!message) return null;
  return (
    <p className="mt-3 text-sm font-medium" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>
      {message.text}
    </p>
  );
}

function EstadoChip({ account }: { account: ClienteRow }) {
  const estado = account.usage ? ESTADO[account.usage.state] : ESTADO.bloqueada;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Chip tone={estado.tone}>{estado.label}</Chip>
      {account.suspended && <Chip tone="danger">suspensa</Chip>}
    </span>
  );
}

// Painel unico de contas cliente (admin): lista comercial + detalhe da conta
// selecionada. Todo POST/PATCH termina em router.refresh() porque o uso e
// DERIVADO dos ledgers no servidor - nao ha estado de saldo no cliente.
export function ClientesManager({ accounts }: { accounts: ClienteRow[] }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(accounts[0]?.id ?? null);
  const selected = accounts.find((a) => a.id === selectedId) ?? null;

  // Nova conta
  const [novaConta, setNovaConta] = useState({ name: "", notes: "" });
  const [criandoConta, setCriandoConta] = useState(false);
  const [msgConta, setMsgConta] = useState<Message>(null);

  // Suspender / reativar
  const [mudandoEstado, setMudandoEstado] = useState(false);
  const [msgEstado, setMsgEstado] = useState<Message>(null);

  // Conceder pacote
  const [pacote, setPacote] = useState({ credits: "", accessDays: "", amountBrl: "", note: "" });
  const [concedendo, setConcedendo] = useState(false);
  const [msgPacote, setMsgPacote] = useState<Message>(null);

  // Novo usuario cliente
  const [novoUsuario, setNovoUsuario] = useState({ email: "", name: "", password: "", teamId: "" });
  const [criandoUsuario, setCriandoUsuario] = useState(false);
  const [msgUsuario, setMsgUsuario] = useState<Message>(null);
  const [teams, setTeams] = useState<{ id: string; name: string; active: boolean }[]>([]);

  // Times (contas OpenAI) para o novo login cliente: sem time o worker nao gera
  // as 4 fotos, entao o campo e obrigatorio na API.
  useEffect(() => {
    let ativo = true;
    fetch("/api/teams")
      .then((res) => res.json())
      .then((data) => {
        if (ativo && data?.ok) setTeams(data.teams);
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, []);

  async function criarConta() {
    setCriandoConta(true);
    setMsgConta(null);
    try {
      const res = await fetch("/api/clientes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: novaConta.name, notes: novaConta.notes }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao criar conta cliente.");
      setNovaConta({ name: "", notes: "" });
      setSelectedId(data.account.id);
      setMsgConta({ type: "success", text: `Conta "${data.account.name}" criada.` });
      router.refresh();
    } catch (error) {
      setMsgConta({ type: "error", text: error instanceof Error ? error.message : "Falha ao criar conta cliente." });
    } finally {
      setCriandoConta(false);
    }
  }

  async function alternarSuspensao(account: ClienteRow) {
    setMudandoEstado(true);
    setMsgEstado(null);
    try {
      const res = await fetch(`/api/clientes/${account.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ suspended: !account.suspended }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao atualizar a conta.");
      setMsgEstado({ type: "success", text: account.suspended ? "Conta reativada." : "Conta suspensa." });
      router.refresh();
    } catch (error) {
      setMsgEstado({ type: "error", text: error instanceof Error ? error.message : "Falha ao atualizar a conta." });
    } finally {
      setMudandoEstado(false);
    }
  }

  async function concederPacote(accountId: string) {
    setConcedendo(true);
    setMsgPacote(null);
    try {
      // Valor em pt-BR: "1.497" e mil e quatrocentos e noventa e sete, e
      // "1.234,56" tem centavos. Number() cru transformava o primeiro em 1,497
      // e o segundo em null silencioso - receita corrompida no relatorio.
      const valorDigitado = pacote.amountBrl.trim();
      const valor = valorDigitado ? parseBrazilianNumber(valorDigitado) : null;
      if (valorDigitado && (valor === null || !/\d/.test(valorDigitado))) {
        throw new Error("Valor R$ inválido — use, por exemplo, 1.497 ou 1.234,56. Deixe em branco para não registrar valor.");
      }
      const res = await fetch(`/api/clientes/${accountId}/grants`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          credits: Number(pacote.credits),
          accessDays: Number(pacote.accessDays),
          amountBrl: valor,
          note: pacote.note,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao conceder o pacote.");
      setPacote({ credits: "", accessDays: "", amountBrl: "", note: "" });
      setMsgPacote({ type: "success", text: `Pacote de ${fmt(data.grant.credits)} cadastros concedido.` });
      router.refresh();
    } catch (error) {
      setMsgPacote({ type: "error", text: error instanceof Error ? error.message : "Falha ao conceder o pacote." });
    } finally {
      setConcedendo(false);
    }
  }

  async function criarUsuario(accountId: string) {
    setCriandoUsuario(true);
    setMsgUsuario(null);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: novoUsuario.email,
          name: novoUsuario.name,
          password: novoUsuario.password,
          role: "cliente",
          clientAccountId: accountId,
          teamId: novoUsuario.teamId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao criar o login do cliente.");
      setNovoUsuario({ email: "", name: "", password: "", teamId: "" });
      setMsgUsuario({ type: "success", text: `Login ${data.user.email} criado.` });
      router.refresh();
    } catch (error) {
      setMsgUsuario({ type: "error", text: error instanceof Error ? error.message : "Falha ao criar o login do cliente." });
    } finally {
      setCriandoUsuario(false);
    }
  }

  return (
    <div className="grid gap-6">
      <Panel variant="flat" className="p-5">
        <div className="mb-1 flex items-center gap-2">
          <Building2 size={18} style={{ color: "var(--muted)" }} />
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Contas cliente</h2>
        </div>
        <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
          Saldo e prazo são calculados dos pacotes vendidos: nada precisa ser desativado na mão. A suspensão é o único
          bloqueio manual.
        </p>

        <div
          className="mb-5 grid gap-3 rounded-card border p-4 sm:grid-cols-[2fr_3fr_auto]"
          style={{ borderColor: "var(--line)", background: "var(--bg)" }}
        >
          <Input
            value={novaConta.name}
            onChange={(e) => setNovaConta((s) => ({ ...s, name: e.target.value }))}
            placeholder="Nome da conta (ex.: Loja do João)"
          />
          <Input
            value={novaConta.notes}
            onChange={(e) => setNovaConta((s) => ({ ...s, notes: e.target.value }))}
            placeholder="Notas (contato, contrato) — opcional"
          />
          <Button onClick={criarConta} disabled={criandoConta || !novaConta.name.trim()}>
            {criandoConta ? "Criando..." : "Nova conta"}
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase" style={{ color: "var(--muted)" }}>
              <tr>
                <th className="py-2">Conta</th>
                <th className="py-2">Logins</th>
                <th className="py-2">Cadastros</th>
                <th className="py-2">Reservados</th>
                <th className="py-2">Validade</th>
                <th className="py-2">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
              {accounts.map((account) => (
                <tr
                  key={account.id}
                  className="border-t"
                  style={{
                    borderColor: "var(--line)",
                    background: account.id === selectedId ? "var(--panel-inset)" : "transparent",
                  }}
                >
                  <td className="py-2.5">
                    <button
                      type="button"
                      className="focus-ring rounded-control px-1 text-left font-medium"
                      style={{ color: "var(--ink)" }}
                      onClick={() => setSelectedId(account.id)}
                    >
                      {account.name}
                    </button>
                  </td>
                  <td className="py-2.5 tabular-nums" style={{ color: "var(--muted)" }}>{fmt(account.users.length)}</td>
                  <td className="py-2.5 tabular-nums" style={{ color: "var(--ink)" }}>
                    {fmt(account.usage?.consumed ?? 0)} / {fmt(account.usage?.totalCredits ?? 0)}
                  </td>
                  <td className="py-2.5 tabular-nums" style={{ color: "var(--muted)" }}>{fmt(account.usage?.reserved ?? 0)}</td>
                  <td className="py-2.5 tabular-nums" style={{ color: "var(--muted)" }}>
                    {account.usage?.validUntil ? shortDate(account.usage.validUntil) : "sem pacote"}
                  </td>
                  <td className="py-2.5"><EstadoChip account={account} /></td>
                </tr>
              ))}
              {!accounts.length && (
                <tr>
                  <td colSpan={6} className="py-4 text-center" style={{ color: "var(--muted)" }}>
                    Nenhuma conta cliente ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Feedback message={msgConta} />
      </Panel>

      {selected && (
        <Panel variant="flat" className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>{selected.name}</h2>
              <EstadoChip account={selected} />
            </div>
            <Button
              variant={selected.suspended ? "secondary" : "ghost"}
              className="h-9 px-3 text-xs"
              style={selected.suspended ? undefined : { color: "var(--danger)" }}
              disabled={mudandoEstado}
              onClick={() => alternarSuspensao(selected)}
            >
              {mudandoEstado ? "Salvando..." : selected.suspended ? "Reativar conta" : "Suspender conta"}
            </Button>
          </div>
          <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
            Cliente desde <span className="tabular-nums">{shortDate(selected.createdAt)}</span>
            {selected.notes ? ` · ${selected.notes}` : ""}
          </p>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Contratados" value={fmt(selected.usage?.totalCredits ?? 0)} sub="cadastros vendidos" />
            <StatTile label="Consumidos" value={fmt(selected.usage?.consumed ?? 0)} sub="aprovações finais" />
            <StatTile label="Saldo" value={fmt(selected.usage?.balance ?? 0)} accent sub={`${fmt(selected.usage?.reserved ?? 0)} reservados`} />
            <StatTile
              label="Pode importar"
              value={fmt(selected.usage?.importAvailable ?? 0)}
              sub={
                selected.usage?.validUntil
                  ? `válido até ${shortDate(selected.usage.validUntil)}`
                  : "sem pacote concedido"
              }
            />
          </div>
          {selected.usage?.state === "grace" && selected.usage.graceUntil && (
            <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>
              Em carência até {shortDate(selected.usage.graceUntil)}: o cliente ainda entra, revisa e exporta o que já
              está pronto — importar, gerar e aprovar seguem bloqueados. Renovar o plano reativa tudo.
            </p>
          )}
          <Feedback message={msgEstado} />

          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <div className="rounded-card border p-4" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
              <div className="mb-3 flex items-center gap-2">
                <PackagePlus size={16} style={{ color: "var(--muted)" }} />
                <h3 className="text-sm font-semibold" style={{ color: "var(--ink)" }}>Conceder pacote</h3>
              </div>
              <div className="mb-3 flex flex-wrap gap-2">
                {PRESETS.map((preset) => (
                  <Button
                    key={preset.label}
                    variant="secondary"
                    className="h-8 px-3 text-xs"
                    onClick={() =>
                      setPacote((s) => ({ ...s, credits: String(preset.credits), accessDays: String(preset.accessDays) }))
                    }
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Input
                  value={pacote.credits}
                  onChange={(e) => setPacote((s) => ({ ...s, credits: e.target.value }))}
                  placeholder="Cadastros"
                  inputMode="numeric"
                  className="tabular-nums"
                />
                <Input
                  value={pacote.accessDays}
                  onChange={(e) => setPacote((s) => ({ ...s, accessDays: e.target.value }))}
                  placeholder="Dias de acesso"
                  inputMode="numeric"
                  className="tabular-nums"
                />
                <Input
                  value={pacote.amountBrl}
                  onChange={(e) => setPacote((s) => ({ ...s, amountBrl: e.target.value }))}
                  placeholder="Valor R$ (opcional)"
                  inputMode="decimal"
                  className="tabular-nums"
                />
              </div>
              <Textarea
                className="mt-3 min-h-16"
                value={pacote.note}
                onChange={(e) => setPacote((s) => ({ ...s, note: e.target.value }))}
                placeholder="Observação da venda (opcional)"
              />
              <Button
                className="mt-3"
                onClick={() => concederPacote(selected.id)}
                disabled={concedendo || !pacote.credits.trim() || !pacote.accessDays.trim()}
              >
                {concedendo ? "Concedendo..." : "Conceder pacote"}
              </Button>
              <Feedback message={msgPacote} />
            </div>

            <div className="rounded-card border p-4" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
              <div className="mb-3 flex items-center gap-2">
                <UserPlus size={16} style={{ color: "var(--muted)" }} />
                <h3 className="text-sm font-semibold" style={{ color: "var(--ink)" }}>Novo login do cliente</h3>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  value={novoUsuario.email}
                  onChange={(e) => setNovoUsuario((s) => ({ ...s, email: e.target.value }))}
                  placeholder="email@cliente.com"
                  type="email"
                />
                <Input
                  value={novoUsuario.name}
                  onChange={(e) => setNovoUsuario((s) => ({ ...s, name: e.target.value }))}
                  placeholder="Nome (opcional)"
                />
                <Input
                  value={novoUsuario.password}
                  onChange={(e) => setNovoUsuario((s) => ({ ...s, password: e.target.value }))}
                  placeholder="Senha (mín. 8)"
                  type="text"
                />
                <Select
                  value={novoUsuario.teamId}
                  onChange={(e) => setNovoUsuario((s) => ({ ...s, teamId: e.target.value }))}
                >
                  <option value="">— escolha o time —</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.active ? team.name : `${team.name} (inativo)`}
                    </option>
                  ))}
                </Select>
              </div>
              <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>
                O time define a conta OpenAI que gera as 4 fotos deste cliente.
              </p>
              <Button
                className="mt-3"
                onClick={() => criarUsuario(selected.id)}
                disabled={
                  criandoUsuario ||
                  !novoUsuario.email.trim() ||
                  novoUsuario.password.length < 8 ||
                  !novoUsuario.teamId
                }
              >
                {criandoUsuario ? "Criando..." : "Criar login"}
              </Button>
              <Feedback message={msgUsuario} />
            </div>
          </div>

          <div className="mt-5 grid gap-4">
            <div>
              <h3 className="mb-2 text-sm font-semibold" style={{ color: "var(--ink)" }}>Logins da conta</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase" style={{ color: "var(--muted)" }}>
                    <tr>
                      <th className="py-2">E-mail</th>
                      <th className="py-2">Nome</th>
                      <th className="py-2">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
                    {selected.users.map((u) => (
                      <tr key={u.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                        <td className="py-2.5 font-medium" style={{ color: "var(--ink)" }}>{u.email}</td>
                        <td className="py-2.5" style={{ color: "var(--muted)" }}>{u.name || "-"}</td>
                        <td className="py-2.5">
                          {u.teamName ? (
                            <span style={{ color: "var(--muted)" }}>{u.teamName}</span>
                          ) : (
                            <Chip tone="warn">sem time</Chip>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!selected.users.length && (
                      <tr>
                        <td colSpan={3} className="py-4 text-center" style={{ color: "var(--muted)" }}>
                          Nenhum login nesta conta ainda.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold" style={{ color: "var(--ink)" }}>Pacotes concedidos</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase" style={{ color: "var(--muted)" }}>
                    <tr>
                      <th className="py-2">Data</th>
                      <th className="py-2">Cadastros</th>
                      <th className="py-2">Dias</th>
                      <th className="py-2">Valor</th>
                      <th className="py-2">Concedido por</th>
                      <th className="py-2">Observação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
                    {selected.grants.map((grant) => (
                      <tr key={grant.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                        <td className="py-2.5 tabular-nums" style={{ color: "var(--muted)" }}>{shortDate(grant.createdAt)}</td>
                        <td className="py-2.5 tabular-nums font-medium" style={{ color: "var(--ink)" }}>{fmt(grant.credits)}</td>
                        <td className="py-2.5 tabular-nums" style={{ color: "var(--muted)" }}>{fmt(grant.accessDays)}</td>
                        <td className="py-2.5 tabular-nums" style={{ color: "var(--ink)" }}>
                          {typeof grant.amountBrl === "number" ? money(grant.amountBrl) : "-"}
                        </td>
                        <td className="py-2.5" style={{ color: "var(--muted)" }}>{grant.grantedByEmail}</td>
                        <td className="py-2.5" style={{ color: "var(--muted)" }}>{grant.note || "-"}</td>
                      </tr>
                    ))}
                    {!selected.grants.length && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center" style={{ color: "var(--muted)" }}>
                          Nenhum pacote concedido — a conta fica bloqueada até a primeira venda.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold" style={{ color: "var(--ink)" }}>Últimos consumos</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase" style={{ color: "var(--muted)" }}>
                    <tr>
                      <th className="py-2">Data</th>
                      <th className="py-2">Produto</th>
                      <th className="py-2">Projeto</th>
                      <th className="py-2">Quem aprovou</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--line)" }}>
                    {selected.consumptions.map((row) => (
                      <tr key={row.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                        <td className="py-2.5 tabular-nums" style={{ color: "var(--muted)" }}>{shortDate(row.createdAt)}</td>
                        <td className="py-2.5" style={{ color: "var(--ink)" }}>{row.productName || "-"}</td>
                        <td className="py-2.5" style={{ color: "var(--muted)" }}>{row.projectName || "-"}</td>
                        <td className="py-2.5" style={{ color: "var(--muted)" }}>{row.userEmail || "-"}</td>
                      </tr>
                    ))}
                    {!selected.consumptions.length && (
                      <tr>
                        <td colSpan={4} className="py-4 text-center" style={{ color: "var(--muted)" }}>
                          Nenhum cadastro consumido ainda.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
