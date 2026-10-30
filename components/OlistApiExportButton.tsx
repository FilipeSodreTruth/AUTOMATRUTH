"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui";

interface QueueItem {
  id: string;
  name: string;
}

// Envia os produtos exportaveis do projeto DIRETO para o Olist (Tiny) via API (cria
// ou atualiza por SKU, com as imagens aprovadas). Um produto por requisicao para
// respeitar o limite de chamadas do Tiny e evitar timeout.
export function OlistApiExportButton() {
  const router = useRouter();
  const [connected, setConnected] = useState<boolean | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [stats, setStats] = useState({ created: 0, updated: 0, skipped: 0, failed: 0 });
  const [current, setCurrent] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const stopRef = useRef(false);

  async function refresh() {
    try {
      const res = await fetch("/api/export/olist-api");
      const data = await res.json();
      if (res.ok && data.ok) {
        setConnected(Boolean(data.connected));
        setQueue(data.products || []);
      }
    } catch {
      setConnected(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function run() {
    if (!queue.length) {
      setMessage("Nenhum produto pronto para exportar (gere as descricoes primeiro).");
      return;
    }
    const ok = window.confirm(
      `Enviar ${queue.length} produto(s) direto para o Olist? Cria os novos e ATUALIZA os que ja existem (mesmo SKU), com as imagens aprovadas.`
    );
    if (!ok) return;

    stopRef.current = false;
    setRunning(true);
    setDone(0);
    setErrors([]);
    setWarnings([]);
    setMessage("");
    const tally = { created: 0, updated: 0, skipped: 0, failed: 0 };
    const errs: string[] = [];
    const warns: string[] = [];

    for (let i = 0; i < queue.length; i++) {
      if (stopRef.current) break;
      const product = queue[i];
      setCurrent(product.name);
      try {
        const res = await fetch("/api/export/olist-api", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ productId: product.id, mode: "update" })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          if (data.action === "created") tally.created++;
          else if (data.action === "updated") tally.updated++;
          else tally.skipped++;
          if (data.warning) warns.push(`${product.name}: ${data.warning}`);
        } else {
          tally.failed++;
          errs.push(`${product.name}: ${data.error || `HTTP ${res.status}`}`);
        }
      } catch (e) {
        tally.failed++;
        errs.push(`${product.name}: ${e instanceof Error ? e.message : "falha de rede"}`);
      }
      setDone(i + 1);
      setStats({ ...tally });
      setErrors([...errs]);
      setWarnings([...warns]);
    }

    const total = tally.created + tally.updated;
    if (total > 0) {
      await fetch("/api/export/olist-api", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ finalize: true, applied: total })
      }).catch(() => {});
    }

    setRunning(false);
    setCurrent("");
    setMessage(
      `${stopRef.current ? "Interrompido" : "Concluido ✔"} — ${tally.created} criado(s), ${tally.updated} atualizado(s), ${tally.skipped} pulado(s), ${tally.failed} com erro.`
    );
    router.refresh();
  }

  if (connected === false) {
    return (
      <div className="flex flex-col items-end gap-1">
        <a
          href="/api/olist/oauth/start"
          className="inline-flex h-10 items-center gap-2 rounded-full border border-[color:var(--warn)] bg-[color:color-mix(in_srgb,var(--warn)_12%,transparent)] px-4 text-sm font-medium text-[color:var(--warn)] hover:bg-[color:color-mix(in_srgb,var(--warn)_18%,transparent)]"
        >
          <Send size={15} /> Conectar Olist para enviar direto
        </a>
        <p className="text-xs" style={{ color: "var(--muted)" }}>Conecte a conta do Olist uma vez; depois o envio direto fica disponivel.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {!running ? (
        <Button type="button" onClick={run} disabled={connected === null}>
          <Send size={15} /> Enviar direto pro Olist ({queue.length})
        </Button>
      ) : (
        <div className="flex items-center gap-3">
          <span className="text-sm" style={{ color: "var(--muted)" }}>
            <Loader2 size={14} className="mr-1 inline animate-spin" />
            {done}/{queue.length} · {stats.created + stats.updated} ok · {stats.failed} erro {current ? `· ${current}` : ""}
          </span>
          <Button type="button" variant="ghost" onClick={() => (stopRef.current = true)}>
            Parar
          </Button>
        </div>
      )}
      <p className="text-xs" style={{ color: "var(--muted)" }}>Cria/atualiza por SKU e anexa as imagens aprovadas. Mantem tambem o CSV.</p>
      {message && <p className="text-xs font-medium" style={{ color: "var(--ok)" }}>{message}</p>}
      {warnings.length > 0 && (
        <div role="alert" className="mt-1 w-full max-w-md text-xs" style={{ color: "var(--warn)" }}>
          <p className="font-medium">{warnings.length} aviso(s) na exportação</p>
          <ul className="mt-1 space-y-0.5 text-left">
            {warnings.slice(0, 20).map((warning, i) => <li key={i}>{warning}</li>)}
          </ul>
        </div>
      )}
      {errors.length > 0 && (
        <details className="mt-1 w-full max-w-md text-right">
          <summary className="cursor-pointer text-xs font-medium" style={{ color: "var(--danger)" }}>{errors.length} erro(s) — ver</summary>
          <ul className="mt-1 space-y-0.5 text-left text-xs" style={{ color: "var(--danger)" }}>
            {errors.slice(0, 20).map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
