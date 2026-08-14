"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";

// Selecao em massa de produtos + exclusao dos selecionados.
// Logica extraida VERBATIM de components/dashboard/DashboardProductGrid.tsx
// (linhas 72, 89-96, 98-118, 494). Diferenca de contrato: a confirmacao NAO usa
// window.confirm — o hook chama opts.onConfirmNeeded(count, run) e o componente
// mostra o ConfirmDialog; ao confirmar, invoca run() para executar a exclusao.
// `storageKey` persiste a selecao no sessionStorage (sobrevive a navegar pra
// um produto e voltar, e a F5, enquanto a aba ficar aberta) - passar uma
// chave unica por projeto pra selecao de um projeto nao aparecer marcada
// em outro.
export function useProductSelection(storageKey: string): {
  selectedIds: Set<string>;
  toggleSelect: (id: string) => void;
  setMany: (ids: string[], checked: boolean) => void;
  setAll: (ids: string[], checked: boolean) => void;
  clear: () => void;
  deleteSelected: (opts: { onConfirmNeeded: (count: number, run: () => void) => void }) => Promise<void>;
  deleting: boolean;
} {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(storageKey))
  );
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    saveSelectionIds(storageKey, [...selectedIds]);
  }, [storageKey, selectedIds]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Aplica o MESMO estado (marcado/desmarcado) a varios ids de uma vez -
  // usado pelo shift+clique (seleciona um intervalo inteiro num so update,
  // em vez de um toggle por id).
  function setMany(ids: string[], checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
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

  return { selectedIds, toggleSelect, setMany, setAll, clear, deleteSelected, deleting };
}
