"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Botao "Liberar" no banner de proibidos: marca o falso positivo como liberado,
// re-roda o lookup do ML e devolve o produto pra fila de curadoria.
export function UnblockProductButton({ productId, productName }: { productId: string; productName: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function liberar() {
    if (!confirm(`Liberar "${productName}"? Ele sai dos proibidos, busca o anuncio no Mercado Livre e entra na fila de curadoria.`)) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/curation/products/${productId}/liberar`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Falha ao liberar.");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao liberar.");
      setLoading(false);
    }
  }

  return (
    <span className="ml-2 inline-flex items-center gap-2">
      <button
        type="button"
        onClick={liberar}
        disabled={loading}
        className="inline-flex rounded-full border border-emerald-600 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
      >
        {loading ? "Liberando..." : "Liberar (nao e proibido)"}
      </button>
      {error && <span className="text-xs font-semibold" style={{ color: "var(--danger)" }}>{error}</span>}
    </span>
  );
}
