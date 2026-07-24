"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui";

interface Status {
  connected: boolean;
  count: number | null;
}

// Puxa os produtos da conta Bling conectada pra dentro do projeto: cria os
// novos e ATUALIZA os existentes por blingProductId/SKU, inclusive o custo
// (alimenta a aba de Precificacao). Uma unica chamada importa tudo - o
// servidor pagina e faz upsert produto a produto (ver app/api/import/bling).
export function BlingImportButton() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function refresh() {
    try {
      const res = await fetch("/api/import/bling");
      const data = await res.json();
      if (res.ok && data.ok) setStatus({ connected: Boolean(data.connected), count: data.count ?? null });
    } catch {
      setStatus({ connected: false, count: null });
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function run() {
    if (!status?.connected) return;
    const ok = window.confirm(
      status.count != null
        ? `Importar ${status.count} produto(s) do Bling? Cria os novos e ATUALIZA os que ja existem (por SKU/vinculo Bling), inclusive o custo.`
        : "Importar produtos do Bling? Cria os novos e ATUALIZA os que ja existem (por SKU/vinculo Bling), inclusive o custo."
    );
    if (!ok) return;

    setRunning(true);
    setMessage(null);
    try {
      const res = await fetch("/api/import/bling", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao importar.");
      const errorNote = data.errors?.length ? ` · ${data.errors.length} com erro` : "";
      setMessage({
        type: "ok",
        text: `Importado ✔ — ${data.created} criado(s), ${data.updated} atualizado(s)${data.skipped ? `, ${data.skipped} pulado(s)` : ""}${errorNote}.`
      });
      router.refresh();
      await refresh();
    } catch (e) {
      setMessage({ type: "err", text: e instanceof Error ? e.message : "Falha ao importar." });
    } finally {
      setRunning(false);
    }
  }

  if (!status?.connected) return null;

  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="ghost" onClick={run} disabled={running}>
        {running ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
        Importar do Bling {status.count != null ? `(${status.count})` : ""}
      </Button>
      <p className="text-xs" style={{ color: "var(--muted)" }}>Cria/atualiza produtos por SKU, inclusive o custo (alimenta a Precificação).</p>
      {message && (
        <p className="text-xs font-medium" style={{ color: message.type === "ok" ? "var(--ok)" : "var(--danger)" }}>{message.text}</p>
      )}
    </div>
  );
}
