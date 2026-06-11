"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Button, Input } from "@/components/ui";

export function RankingSearch() {
  const [niche, setNiche] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit() {
    setLoading(true);
    await fetch("/api/n8n/ranking/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nicho: niche })
    });
    setLoading(false);
    window.location.reload();
  }
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Input value={niche} onChange={(event) => setNiche(event.target.value)} placeholder="Digite o nicho" />
      <Button onClick={submit} disabled={!niche || loading}><Search size={16} /> Buscar mais vendidos</Button>
    </div>
  );
}
