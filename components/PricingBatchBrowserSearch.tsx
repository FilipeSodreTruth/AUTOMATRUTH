"use client";

import { useState } from "react";
import { Chrome } from "lucide-react";
import { Button } from "@/components/ui";

// Dispara a busca em lote pela extensao Chrome: monta a fila de produtos pendentes
// e abre a primeira busca do Mercado Livre com o estado inicial no hash da URL.
// A extensao percorre o resto da fila sozinha.
export function PricingBatchBrowserSearch() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(mode: "pending" | "all") {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/pricing/competitors/queue?mode=${mode}`);
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || `Fila retornou HTTP ${response.status}`);
      }
      const items: Array<{ id: string; name: string }> = data.items || [];
      if (!items.length) {
        throw new Error(mode === "pending" ? "Nenhum produto pendente de concorrentes nesta rodada." : "Nenhum produto na rodada.");
      }

      const confirmed = window.confirm(
        `A extensao vai buscar ${items.length} produto(s) no Mercado Livre, um por um, nesta aba nova. ` +
          "Deixe a aba aberta ate aparecer 'Concluido'. Continuar?"
      );
      if (!confirmed) return;

      const tokenResponse = await fetch("/api/auth/extension-token");
      const tokenData = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !tokenData.token) {
        throw new Error("Falha ao gerar o token da extensao. Recarregue a pagina.");
      }

      const state = {
        callbackUrl: `${window.location.origin}/api/pricing/competitors/browser-search?token=${encodeURIComponent(tokenData.token)}`,
        items,
        index: 0,
        captured: 0
      };
      const firstUrl = `https://lista.mercadolivre.com.br/${encodeURIComponent(items[0].name).replaceAll("%20", "-")}`;
      window.open(`${firstUrl}#tmBatchInit=${encodeURIComponent(JSON.stringify(state))}`, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao montar a fila.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        <Button type="button" variant="secondary" disabled={loading} onClick={() => start("pending")}>
          <Chrome size={15} /> Buscar no navegador (pendentes)
        </Button>
        <Button type="button" variant="ghost" disabled={loading} onClick={() => start("all")}>
          Todos
        </Button>
      </div>
      <p className="text-xs" style={{ color: "var(--muted)" }}>Requer a extensao Truth Pricing instalada no Chrome.</p>
      {error && <p className="text-xs" style={{ color: "var(--danger)" }}>{error}</p>}
    </div>
  );
}
