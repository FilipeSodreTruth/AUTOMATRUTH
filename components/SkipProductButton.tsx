"use client";

import { useState } from "react";
import { SkipForward } from "lucide-react";
import { Button } from "@/components/ui";

export function SkipProductButton({ productId }: { productId: string }) {
  const [loading, setLoading] = useState(false);

  async function skip() {
    setLoading(true);
    const response = await fetch(`/api/n8n/products/${productId}/decision`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        decision: "ignored",
        useTechnicalMl: "nao",
        useQuestionsMl: false,
        operatorNote: "Produto pulado pelo operador."
      })
    });
    const data = await response.json();
    window.location.href = data.nextProductId ? `/products/${data.nextProductId}` : "/dashboard";
  }

  return (
    <Button variant="secondary" onClick={skip} disabled={loading}>
      <SkipForward size={16} /> {loading ? "Pulando..." : "Pular produto"}
    </Button>
  );
}
