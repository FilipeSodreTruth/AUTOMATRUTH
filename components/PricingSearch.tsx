"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Button, Input } from "@/components/ui";

export function PricingSearch() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit() {
    setLoading(true);
    await fetch("/api/n8n/pricing/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query })
    });
    setLoading(false);
    window.location.reload();
  }
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, SKU, GTIN ou link do Mercado Livre" />
      <Button onClick={submit} disabled={!query || loading}><Search size={16} /> Analisar concorrentes</Button>
    </div>
  );
}
