"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, Copy, Link2, Loader2, Save } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

interface Status {
  connected: boolean;
  configured: boolean;
  mode?: "own" | "company";
  companyAppAvailable?: boolean;
  accountName?: string | null;
  clientId?: string;
  projectName?: string;
  expiresAt?: string;
  redirectUri?: string;
}

// Cada projeto pode usar o app Bling da empresa (padrao) ou o proprio app (legado/avancado).
// Sem projectId -> usa o projeto atual (cookie); com projectId -> aquele projeto.
export function BlingProjectPanel({ collapsible = false, projectId, showOwnApp = true }: { collapsible?: boolean; projectId?: string; showOwnApp?: boolean }) {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const [open, setOpen] = useState(!collapsible);
  const [status, setStatus] = useState<Status | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  // Endereco de retorno REAL do servidor (vem do /status, respeita BLING_REDIRECT_URI).
  // Enquanto o status nao carrega, cai no dominio acessado como aproximacao.
  const redirectUri = status?.redirectUri || (typeof window !== "undefined" ? `${window.location.origin}/api/bling/oauth/callback` : "");

  async function load() {
    try {
      const res = await fetch(`/api/bling/status${qs}`);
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
      const res = await fetch("/api/bling/app", {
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
      await fetch(`/api/bling/app${qs}`, { method: "DELETE" });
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

  function renderOwnAppForm() {
    return (
      <>
        <ol className="mb-3 mt-3 list-decimal space-y-1 pl-5 text-sm" style={{ color: "var(--muted)" }}>
          <li>
            Acesse{" "}
            <a className="font-medium hover:underline" style={{ color: "var(--info)" }} href="https://developer.bling.com.br/aplicativos" target="_blank" rel="noreferrer">
              developer.bling.com.br
            </a>{" "}
            e crie um aplicativo (tipo <strong>Web</strong>).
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
              href={`/api/bling/oauth/start${qs}`}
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

        <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>O token renova sozinho depois de conectar.</p>
        {message && (
          <p className="mt-2 text-sm font-medium" style={{ color: message.type === "ok" ? "var(--ok)" : "var(--danger)" }}>{message.text}</p>
        )}
      </>
    );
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
          Bling deste projeto {status?.projectName ? `· ${status.projectName}` : ""}
        </h2>
        {status && (
          <span className="ml-auto">
            <Chip tone={status.connected ? "ok" : status.configured ? "warn" : "muted"}>
              {status.connected
                ? status.accountName
                  ? `Conectado · ${status.accountName}`
                  : "Conectado"
                : status.configured
                ? "Falta conectar"
                : "Não configurado"}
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
          {showOwnApp ? (
            <div className="mt-3">
              {/* 1a opcao (padrao): app do PROPRIO cliente — conecta a conta dele sem homologacao */}
              {renderOwnAppForm()}
              {/* 2a opcao: app UNICO da empresa — so conecta contas de terceiros se o app estiver homologado no Bling */}
              {status?.companyAppAvailable && (
                <details className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
                  <summary className="cursor-pointer text-xs font-medium" style={{ color: "var(--muted)" }}>
                    2ª opção: conectar pelo app único da empresa
                  </summary>
                  <div className="mt-3">
                    <p className="mb-2 text-xs" style={{ color: "var(--muted)" }}>
                      Conecta a conta do cliente pelo app da empresa, sem cadastrar Client ID/Secret. Só funciona quando o app da empresa está <b>homologado</b> no Bling para acessar contas de terceiros — caso contrário o Bling não mostra o botão de autorizar.
                    </p>
                    <a
                      href={`/api/bling/oauth/start${qs}`}
                      className="focus-ring inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition hover:brightness-110"
                  style={{ background: "var(--neon)", color: "var(--accent-ink)" }}
                    >
                      <Link2 size={15} /> {status.connected ? "Reconectar" : "Conectar Bling (app da empresa)"}
                    </a>
                  </div>
                </details>
              )}
            </div>
          ) : status?.companyAppAvailable ? (
            <div className="mt-3">
              <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
                Vincula a conta Bling do cliente a este projeto pelo <b>app da empresa</b>.
              </p>
              <a
                href={`/api/bling/oauth/start${qs}`}
                className="focus-ring inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition hover:brightness-110"
              style={{ background: "var(--neon)", color: "var(--accent-ink)" }}
              >
                <Link2 size={15} /> {status.connected ? "Reconectar" : "Conectar Bling"}
              </a>
              {status.connected && (
                <Button variant="ghost" onClick={disconnect} disabled={busy} className="ml-2">
                  Desconectar
                </Button>
              )}
              {message && (
                <p className="mt-2 text-sm font-medium" style={{ color: message.type === "ok" ? "var(--ok)" : "var(--danger)" }}>{message.text}</p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>
              Este projeto usa um app Bling próprio. Peça a um administrador para configurar.
            </p>
          )}
        </>
      )}
    </Panel>
  );
}
