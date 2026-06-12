"use client";

import { useState } from "react";
import { Chrome } from "lucide-react";
import { Button } from "@/components/ui";

// Dispara a busca de descricoes em lote pela extensao Chrome: monta a fila de
// produtos da curadoria sem fonte confiavel e abre a primeira busca do Mercado
// Livre com o estado inicial no hash da URL. A extensao abre o melhor anuncio
// de cada produto e captura a descricao + ficha tecnica.
export function CurationBatchBrowserSearch() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualPick, setManualPick] = useState(false);

  async function start(mode: "pending" | "all") {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/curation/browser-source/queue?mode=${mode}`);
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || `Fila retornou HTTP ${response.status}`);
      }
      const items: Array<{ id: string; name: string; brand: string }> = data.items || [];
      if (!items.length) {
        throw new Error(
          mode === "pending" ? "Nenhum produto com baixa confianca para buscar." : "Nenhum produto pendente de revisao."
        );
      }

      const confirmed = window.confirm(
        manualPick
          ? `A extensao vai abrir a busca de ${items.length} produto(s) no Mercado Livre, um por um, e VOCE escolhe o anuncio certo clicando em "Usar este anuncio". Continuar?`
          : `A extensao vai buscar ${items.length} produto(s) no Mercado Livre, abrir o anuncio mais parecido de cada um ` +
              "e capturar a descricao para a curadoria. Deixe a aba nova aberta ate aparecer 'Concluido'. Continuar?"
      );
      if (!confirmed) return;

      const tokenResponse = await fetch("/api/auth/extension-token");
      const tokenData = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !tokenData.token) {
        throw new Error("Falha ao gerar o token da extensao. Recarregue a pagina.");
      }

      const state = {
        mode: "description",
        pick: manualPick ? "manual" : "auto",
        callbackUrl: `${window.location.origin}/api/curation/browser-source?token=${encodeURIComponent(tokenData.token)}`,
        items,
        index: 0,
        captured: 0,
        skipped: 0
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
          <Chrome size={15} /> Buscar descricoes (baixa confianca)
        </Button>
        <Button type="button" variant="ghost" disabled={loading} onClick={() => start("all")}>
          Todos
        </Button>
      </div>
      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
        <input type="checkbox" checked={manualPick} onChange={(event) => setManualPick(event.target.checked)} />
        Eu escolho o anuncio de cada produto (modo manual)
      </label>
      <p className="text-xs text-slate-500">Requer a extensao Truth Pricing instalada no Chrome.</p>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
