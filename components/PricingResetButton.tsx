"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui";
import { ConfirmDialog } from "@/components/ConfirmDialog";

export function PricingResetButton() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function reset() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/pricing/runs", { method: "DELETE" });
      if (!response.ok) {
        setError(`Não deu para apagar as rodadas (erro ${response.status}). Nada foi alterado — tente de novo.`);
        setLoading(false);
        setOpen(false);
        return;
      }
      window.location.reload();
    } catch {
      setError("Sem conexão com o servidor. Nada foi alterado — tente de novo.");
      setLoading(false);
      setOpen(false);
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} disabled={loading}>
        <RotateCcw size={16} /> Resetar precificação
      </Button>
      {error && <p role="status" aria-live="polite" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
      <ConfirmDialog
        open={open}
        tone="danger"
        title="Apagar todas as rodadas de precificação?"
        description="Todas as rodadas salvas, de todos os produtos, serão apagadas. Não tem como desfazer."
        confirmLabel="Apagar tudo"
        cancelLabel="Manter rodadas"
        busy={loading}
        onConfirm={reset}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
