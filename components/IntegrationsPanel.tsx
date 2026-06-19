"use client";

import { useEffect, useState } from "react";
import { Link2, Loader2, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui";

interface ConnState {
  loading: boolean;
  connected: boolean;
  detail?: string;
}

// Painel de Integracoes: status + botao de conectar Bling e Mercado Livre, para
// nao precisar lembrar das URLs /api/*/oauth/start.
export function IntegrationsPanel() {
  const [bling, setBling] = useState<ConnState>({ loading: true, connected: false });
  const [ml, setMl] = useState<ConnState>({ loading: true, connected: false });

  async function load() {
    setBling((s) => ({ ...s, loading: true }));
    setMl((s) => ({ ...s, loading: true }));
    try {
      const res = await fetch("/api/bling/status");
      const data = await res.json();
      setBling({
        loading: false,
        connected: Boolean(data.connected),
        detail: data.connected && data.expiresAt ? `Token renova automaticamente (validade ${formatDate(data.expiresAt)})` : undefined
      });
    } catch {
      setBling({ loading: false, connected: false });
    }
    try {
      const res = await fetch("/api/ml/status");
      const data = await res.json();
      setMl({
        loading: false,
        connected: Boolean(data.connected),
        detail: data.connected ? `Usuario ${data.apiCheck?.nickname || data.mlUserId || ""}`.trim() : undefined
      });
    } catch {
      setMl({ loading: false, connected: false });
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <Card className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <Link2 size={18} className="text-slate-500" />
        <h2 className="text-base font-semibold">Integracoes</h2>
      </div>
      <p className="mb-4 text-sm text-slate-600">
        Conecte as contas uma vez; o token renova sozinho. Necessario para o envio direto pro Bling e as consultas do Mercado Livre.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Row name="Bling" state={bling} startUrl="/api/bling/oauth/start" />
        <Row name="Mercado Livre" state={ml} startUrl="/api/ml/oauth/start" />
      </div>
      <button onClick={load} className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800">
        <RefreshCw size={13} /> Atualizar status
      </button>
    </Card>
  );
}

function Row({ name, state, startUrl }: { name: string; state: ConnState; startUrl: string }) {
  return (
    <div className="flex items-center justify-between rounded-md border border-slate-200 px-4 py-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-900">{name}</span>
          {state.loading ? (
            <Loader2 size={13} className="animate-spin text-slate-400" />
          ) : state.connected ? (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Conectado</span>
          ) : (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Nao conectado</span>
          )}
        </div>
        {state.detail && <p className="mt-0.5 text-xs text-slate-500">{state.detail}</p>}
      </div>
      <a
        href={startUrl}
        className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium ${
          state.connected ? "border border-slate-200 text-slate-700 hover:bg-slate-50" : "bg-slate-900 text-white hover:bg-slate-800"
        }`}
      >
        <Link2 size={14} /> {state.connected ? "Reconectar" : "Conectar"}
      </a>
    </div>
  );
}

function formatDate(value: string) {
  try {
    return new Date(value).toLocaleDateString("pt-BR");
  } catch {
    return "";
  }
}
