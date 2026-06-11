"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui";

export function PricingResetButton() {
  const [loading, setLoading] = useState(false);

  async function reset() {
    const confirmed = window.confirm("Apagar todas as rodadas de precificacao salvas?");
    if (!confirmed) return;

    setLoading(true);
    await fetch("/api/pricing/runs", { method: "DELETE" });
    window.location.reload();
  }

  return (
    <Button variant="secondary" onClick={reset} disabled={loading}>
      <RotateCcw size={16} /> {loading ? "Resetando..." : "Resetar precificacao"}
    </Button>
  );
}
