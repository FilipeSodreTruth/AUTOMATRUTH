"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Selecao em massa de produtos + exclusao dos selecionados.
// Logica extraida VERBATIM de components/dashboard/DashboardProductGrid.tsx
// (linhas 72, 89-96, 98-118, 494). Diferenca de contrato: a confirmacao NAO usa
// window.confirm — o hook chama opts.onConfirmNeeded(count, run) e o componente
// mostra o ConfirmDialog; ao confirmar, invoca run() para executar a exclusao.
export function useProductSelection(): {
  selectedIds: Set<string>;
  toggleSelect: (id: string) => void;
  setAll: (ids: string[], checked: boolean) => void;
  clear: () => void;
  deleteSelected: (opts: { onConfirmNeeded: (count: number, run: () => void) => void }) => Promise<void>;
  deleting: boolean;
} {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Corpo do onChange do checkbox "Selecionar todos" (linha 494 do grid).
  function setAll(ids: string[], checked: boolean) {
    setSelectedIds(checked ? new Set(ids) : new Set());
  }

  function clear() {
    setSelectedIds(new Set());
  }

  async function deleteSelected(opts: { onConfirmNeeded: (count: number, run: () => void) => void }) {
    const ids = [...selectedIds];
    if (!ids.length) return;
    opts.onConfirmNeeded(ids.length, () => {
      void (async () => {
        setDeleting(true);
        try {
          const res = await fetch("/api/curation/products/delete", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ids })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao excluir.");
          setSelectedIds(new Set());
          router.refresh();
        } catch (error) {
          window.alert(error instanceof Error ? error.message : "Falha ao excluir.");
        } finally {
          setDeleting(false);
        }
      })();
    });
  }

  return { selectedIds, toggleSelect, setAll, clear, deleteSelected, deleting };
}
