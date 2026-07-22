"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";

// Botao "Liberar" no banner de proibidos: marca o falso positivo como liberado,
// re-roda o lookup do ML e devolve o produto pra fila de curadoria.
export function UnblockProductButton({ productId, productName }: { productId: string; productName: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function liberar() {
    setConfirmOpen(false);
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
        onClick={() => setConfirmOpen(true)}
        disabled={loading}
        className="inline-flex rounded-full border border-[color:var(--ok)] bg-[color:color-mix(in_srgb,var(--ok)_12%,transparent)] px-2.5 py-0.5 text-xs font-bold text-[color:var(--ok)] transition hover:bg-[color:color-mix(in_srgb,var(--ok)_18%,transparent)] disabled:opacity-50"
      >
        {loading ? "Liberando..." : "Liberar (não é proibido)"}
      </button>
      {error && <span className="text-xs font-semibold" style={{ color: "var(--danger)" }}>{error}</span>}
      <ConfirmDialog
        open={confirmOpen}
        title="Liberar produto"
        description={<>Liberar <b>&quot;{productName}&quot;</b>? Ele sai dos proibidos, busca o anúncio no Mercado Livre e entra na fila de curadoria.</>}
        confirmLabel="Liberar"
        onConfirm={liberar}
        onCancel={() => setConfirmOpen(false)}
      />
    </span>
  );
}
