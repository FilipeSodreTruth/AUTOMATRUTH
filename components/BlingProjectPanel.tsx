"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, Copy, Link2, Loader2, Save } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";

interface Status {
  connected: boolean;
  configured: boolean;
  mode?: "own" | "company";
  companyAppAvailable?: boolean;
  accountName?: string | null;
  clientId?: string;
  projectName?: string;
  expiresAt?: string;
}

// Cada projeto pode usar o app Bling da empresa (padrao) ou o proprio app (legado/avancado).
// Sem projectId -> usa o projeto atual (cookie); com projectId -> aquele projeto.
export function BlingProjectPanel({ collapsible = false, projectId }: { collapsible?: boolean; projectId?: string }) {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const [open, setOpen] = useState(!collapsible);
  const [status, setStatus] = useState<Status | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const redirectUri = typeof window !== "undefined" ? `${window.location.origin}/api/bling/oauth/callback` : "";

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
        <ol className="mb-3 mt-3 list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>
            Acesse{" "}
            <a className="font-medium text-blue-700 hover:underline" href="https://developer.bling.com.br/aplicativos" target="_blank" rel="noreferrer">
              developer.bling.com.br
            </a>{" "}
            e crie um aplicativo (tipo <strong>Web</strong>).
          </li>
          <li className="flex flex-wrap items-center gap-1">
            Em <strong>URL de redirecionamento</strong>, cole:
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{redirectUri || "..."}</code>
            <button onClick={copyRedirect} className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-xs hover:bg-slate-50">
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
              className="inline-flex h-10 items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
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

        <p className="mt-2 text-xs text-slate-500">O token renova sozinho depois de conectar.</p>
        {message && <p className={`mt-2 text-sm font-medium ${message.type === "ok" ? "text-emerald-700" : "text-red-600"}`}>{message.text}</p>}
      </>
    );
  }

  return (
    <Card className="p-5">
      <button
        type="button"
        onClick={() => collapsible && setOpen((v) => !v)}
        className={`flex w-full items-center gap-2 ${collapsible ? "" : "cursor-default"}`}
      >
        <Link2 size={18} className="text-slate-500" />
        <h2 className="text-base font-semibold">Bling deste projeto {status?.projectName ? `· ${status.projectName}` : ""}</h2>
        {status && (
          <span
            className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${
              status.connected ? "bg-emerald-50 text-emerald-700" : status.configured ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"
            }`}
          >
            {status.connected
              ? status.accountName
                ? `Conectado · ${status.accountName}`
                : "Conectado"
              : status.configured
              ? "Falta conectar"
              : "Nao configurado"}
          </span>
        )}
        {collapsible && <ChevronDown size={18} className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""} ${status ? "" : "ml-auto"}`} />}
      </button>

      {!open ? null : (
        <>
          {status?.mode === "company" ? (
            <div className="mt-3">
              <p className="mb-3 text-sm text-slate-600">
                Vincula a conta Bling do cliente a este projeto pelo <b>app da empresa</b>. Sem cadastrar nada.
              </p>
              {status.companyAppAvailable ? (
                <>
                  <a
                    href={`/api/bling/oauth/start${qs}`}
                    className="inline-flex h-10 items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
                  >
                    <Link2 size={15} /> {status.connected ? "Reconectar" : "Conectar Bling"}
                  </a>
                  {status?.connected && (
                    <Button variant="ghost" onClick={disconnect} disabled={busy} className="ml-2">
                      Desconectar
                    </Button>
                  )}
                  {message && <p className={`mt-2 text-sm font-medium ${message.type === "ok" ? "text-emerald-700" : "text-red-600"}`}>{message.text}</p>}
                </>
              ) : (
                <p className="text-xs text-slate-500">
                  Configure BLING_CLIENT_ID e BLING_CLIENT_SECRET no servidor para conectar pelo app da empresa (ou use seu proprio app abaixo).
                </p>
              )}
              <details className="mt-4">
                <summary className="cursor-pointer text-xs font-medium text-slate-500">Usar meu proprio app Bling (avancado)</summary>
                <div className="mt-3">{renderOwnAppForm()}</div>
              </details>
            </div>
          ) : (
            renderOwnAppForm()
          )}
        </>
      )}
    </Card>
  );
}
