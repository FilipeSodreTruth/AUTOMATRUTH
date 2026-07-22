"use client";

import { useEffect, useState } from "react";
import { Link2, Loader2, RefreshCw } from "lucide-react";
import { Chip, Panel } from "@/components/hud";

interface ConnState {
  loading: boolean;
  connected: boolean;
  detail?: string;
}

// Painel de Integracoes: status + botao de conectar Bling e Mercado Livre, para
// nao precisar lembrar das URLs /api/*/oauth/start.
export function IntegrationsPanel() {
  const [ml, setMl] = useState<ConnState>({ loading: true, connected: false });

  async function load() {
    setMl((s) => ({ ...s, loading: true }));
    try {
      const res = await fetch("/api/ml/status");
      const data = await res.json();
      setMl({
        loading: false,
        connected: Boolean(data.connected),
        detail: data.connected ? `Usuário ${data.apiCheck?.nickname || data.mlUserId || ""}`.trim() : undefined
      });
    } catch {
      setMl({ loading: false, connected: false });
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <Link2 size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Integrações</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Conecte a conta uma vez; o token renova sozinho. O Bling é configurado por projeto (painel abaixo).
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Row name="Mercado Livre" state={ml} startUrl="/api/ml/oauth/start" />
      </div>
      <button
        onClick={load}
        className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium hover:underline"
        style={{ color: "var(--muted)" }}
      >
        <RefreshCw size={13} /> Atualizar status
      </button>
    </Panel>
  );
}

function Row({ name, state, startUrl }: { name: string; state: ConnState; startUrl: string }) {
  return (
    <div className="flex items-center justify-between rounded-card border px-4 py-3" style={{ borderColor: "var(--line)" }}>
      <div>
        <div className="flex items-center gap-2">
          <span className="font-medium" style={{ color: "var(--ink)" }}>{name}</span>
          {state.loading ? (
            <Loader2 size={13} className="animate-spin" style={{ color: "var(--muted)" }} />
          ) : state.connected ? (
            <Chip tone="ok">Conectado</Chip>
          ) : (
            <Chip tone="muted">Não conectado</Chip>
          )}
        </div>
        {state.detail && <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>{state.detail}</p>}
      </div>
      <a
        href={startUrl}
        className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition"
        style={
          state.connected
            ? { border: "1px solid var(--line)", color: "var(--ink)" }
              : { background: "var(--neon)", color: "var(--accent-ink)" }
        }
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
