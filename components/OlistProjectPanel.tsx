"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, ChevronDown, Copy, Link2, Loader2, Save } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

interface Status {
  connected: boolean;
  configured: boolean;
  accountName?: string | null;
  clientId?: string;
  projectName?: string;
  expiresAt?: string;
  redirectUri?: string;
  // Refresh do Keycloak expira em ~24h: passou, a conexao esta morta (reconectar).
  refreshExpired?: boolean;
}

// Painel de conexao do Olist (Tiny) por projeto. Ao contrario do Bling, NAO existe
// app da empresa: o app OAuth e criado na conta Tiny de cada cliente, entao SEMPRE
// exige clientId/secret proprios. Sem projectId -> projeto atual (cookie).
// showCredentials=false (operador comum): esconde o form/instrucoes de Client ID/Secret
// (setup tecnico, so admin) e mostra apenas o status + Conectar/Reconectar quando ja
// configurado — mesmo padrao do showOwnApp do BlingProjectPanel.
export function OlistProjectPanel({ collapsible = false, projectId, showCredentials = true }: { collapsible?: boolean; projectId?: string; showCredentials?: boolean }) {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const [open, setOpen] = useState(!collapsible);
  const [status, setStatus] = useState<Status | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  // Endereco de retorno REAL do servidor (vem do /status, respeita OLIST_REDIRECT_URI).
  // Enquanto o status nao carrega, cai no dominio acessado como aproximacao.
  const redirectUri = status?.redirectUri || (typeof window !== "undefined" ? `${window.location.origin}/api/olist/oauth/callback` : "");

  async function load() {
    try {
      const res = await fetch(`/api/olist/status${qs}`);
      const data = await res.json();
      if (res.ok && data.ok) {
        setStatus(data);
        if (data.clientId) setClientId((prev) => prev || data.clientId);
      }
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function save() {
    if (!clientId.trim() || !clientSecret.trim()) {
      setMessage({ type: "err", text: "Preencha o Client ID e o Client Secret." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/olist/app", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientId: clientId.trim(), clientSecret: clientSecret.trim(), projectId })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao salvar.");
      setClientSecret("");
      setMessage({ type: "ok", text: "Salvo. Agora clique em Conectar para autorizar." });
      await load();
    } catch (e) {
      setMessage({ type: "err", text: e instanceof Error ? e.message : "Falha ao salvar." });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await fetch(`/api/olist/app${qs}`, { method: "DELETE" });
      await load();
      setMessage({ type: "ok", text: "Desconectado. O Client ID/Secret continua salvo; reconecte quando quiser." });
    } finally {
      setBusy(false);
    }
  }

  function copyRedirect() {
    navigator.clipboard.writeText(redirectUri).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }

  return (
    <Panel variant="flat" className="p-5">
      <button
        type="button"
        onClick={() => collapsible && setOpen((v) => !v)}
        className={`flex w-full items-center gap-2 ${collapsible ? "" : "cursor-default"}`}
      >
        <Link2 size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>
          Olist deste projeto {status?.projectName ? `· ${status.projectName}` : ""}
        </h2>
        {status && (
          <span className="ml-auto">
            <Chip tone={status.connected ? "ok" : status.refreshExpired || status.configured ? "warn" : "muted"}>
              {status.connected
                ? status.accountName
                  ? `Conectado · ${status.accountName}`
                  : "Conectado"
                : status.refreshExpired
                ? "Conexao expirada"
                : status.configured
                ? "Falta conectar"
                : "Nao configurado"}
            </Chip>
          </span>
        )}
        {collapsible && (
          <ChevronDown
            size={18}
            className={`transition-transform ${open ? "rotate-180" : ""} ${status ? "" : "ml-auto"}`}
            style={{ color: "var(--muted)" }}
          />
        )}
      </button>

      {!open ? null : (
        <>
          {/* Conexao expirada: o refresh token do Keycloak passou de ~24h, precisa reconectar. */}
          {status?.refreshExpired && (
            <div
              className="mt-3 flex flex-wrap items-center gap-2 rounded-card border px-3 py-2 text-sm"
              style={{ borderColor: "var(--warn)", color: "var(--warn)" }}
            >
              <AlertTriangle size={15} />
              <span>Conexão expirada — reconectar.</span>
              <a
                href={`/api/olist/oauth/start${qs}`}
                className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition hover:brightness-110"
              style={{ background: "var(--neon)", color: "var(--accent-ink)" }}
              >
                <Link2 size={13} /> Reconectar
              </a>
            </div>
          )}

          {!showCredentials ? (
            <div className="mt-3">
              {status?.configured ? (
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/olist/oauth/start${qs}`}
                    className="focus-ring inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition hover:brightness-110"
              style={{ background: "var(--neon)", color: "var(--accent-ink)" }}
                  >
                    <Link2 size={15} /> {status.connected ? "Reconectar" : "Conectar"}
                  </a>
                  {status?.connected && (
                    <Button variant="ghost" onClick={disconnect} disabled={busy}>
                      Desconectar
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-sm" style={{ color: "var(--muted)" }}>
                  Peça a um administrador para configurar as credenciais do Olist.
                </p>
              )}
              {message && (
                <p className="mt-2 text-sm font-medium" style={{ color: message.type === "ok" ? "var(--ok)" : "var(--danger)" }}>{message.text}</p>
              )}
            </div>
          ) : (
            <>
          <ol className="mb-3 mt-3 list-decimal space-y-1 pl-5 text-sm" style={{ color: "var(--muted)" }}>
            <li>
              Na conta Tiny do cliente, acesse <strong>Configuracoes &gt; Aplicativos</strong> e crie um novo aplicativo.
            </li>
            <li className="flex flex-wrap items-center gap-1">
              Em <strong>URL de redirecionamento</strong>, cole:
              <code className="rounded px-1.5 py-0.5 text-xs" style={{ background: "var(--bg)", color: "var(--ink)" }}>{redirectUri || "..."}</code>
              <button
                onClick={copyRedirect}
                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs hover:bg-[color:var(--line)]"
                style={{ borderColor: "var(--line)", color: "var(--ink)" }}
              >
                {copied ? <><Check size={11} /> copiado</> : <><Copy size={11} /> copiar</>}
              </button>
            </li>
            <li>Copie o <strong>Client ID</strong> e o <strong>Client Secret</strong> do app e cole abaixo.</li>
          </ol>

          <div className="grid gap-2 sm:grid-cols-2">
            <Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Client ID" />
            <Input
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder={status?.configured ? "Client Secret (••• salvo — preencha p/ trocar)" : "Client Secret"}
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button onClick={save} disabled={busy}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Salvar
            </Button>
            {status?.configured && (
              <a
                href={`/api/olist/oauth/start${qs}`}
                className="focus-ring inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition hover:brightness-110"
                  style={{ background: "var(--neon)", color: "var(--accent-ink)" }}
              >
                <Link2 size={15} /> {status.connected ? "Reconectar" : "Conectar"}
              </a>
            )}
            {status?.connected && (
              <Button variant="ghost" onClick={disconnect} disabled={busy}>
                Desconectar
              </Button>
            )}
          </div>

          <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>O token renova sozinho depois de conectar (o refresh expira em ~24h sem uso).</p>
          {message && (
            <p className="mt-2 text-sm font-medium" style={{ color: message.type === "ok" ? "var(--ok)" : "var(--danger)" }}>{message.text}</p>
          )}
            </>
          )}
        </>
      )}
    </Panel>
  );
}
