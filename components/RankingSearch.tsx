"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Button, Input } from "@/components/ui";

export function RankingSearch() {
  const router = useRouter();
  const [niche, setNiche] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/ranking/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nicho: niche })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao buscar mais vendidos.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao buscar mais vendidos.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={niche}
          onChange={(event) => setNiche(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && niche && !loading && submit()}
          placeholder="Digite o nicho (ex.: aquecedor, fone bluetooth)"
        />
        <Button onClick={submit} disabled={!niche || loading}>
          <Search size={16} /> {loading ? "Buscando..." : "Buscar mais vendidos"}
        </Button>
      </div>
      {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
      {loading && <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Consultando o Mercado Livre (mais vendidos + precos)... pode levar alguns segundos.</p>}
    </div>
  );
}
