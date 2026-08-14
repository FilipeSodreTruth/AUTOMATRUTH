"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui";

// Aviso quando o time do projeto esta sem credito na OpenAI e tem foto(s)
// travada(s) por isso (categoria "cota" de lib/image-error-humano.ts). Contagem
// vem pronta do servidor (page.tsx); o botao so dispara o requeue e atualiza.
export function QuotaBlockedBanner({ count, teamName }: { count: number; teamName: string | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (count <= 0) return null;

  async function retry() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/products/requeue-quota", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao tentar gerar de novo.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao tentar gerar de novo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="mb-6 flex w-full flex-wrap items-start gap-3 rounded-card border px-4 py-3"
      style={{ borderColor: "var(--warn)", background: "color-mix(in srgb, var(--warn) 15%, transparent)" }}
    >
      <AlertTriangle size={18} className="mt-0.5 shrink-0" style={{ color: "var(--warn)" }} />
      <p className="flex-1 text-sm" style={{ color: "var(--ink)" }}>
        {teamName ? <>O time <strong>{teamName}</strong> está</> : "Este projeto está"} sem crédito na OpenAI —{" "}
        <strong>{count}</strong> foto{count === 1 ? "" : "s"} travada{count === 1 ? "" : "s"} esperando geração.
        {error && <span className="ml-2" style={{ color: "var(--danger)" }}>{error}</span>}
      </p>
      <Button variant="secondary" className="h-8 shrink-0 px-3 text-xs" disabled={loading} onClick={retry}>
        {loading ? "Tentando..." : "Tentar gerar de novo"}
      </Button>
    </div>
  );
}
