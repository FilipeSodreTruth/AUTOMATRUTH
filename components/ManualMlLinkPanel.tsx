"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link as LinkIcon, Search } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

export function ManualMlLinkPanel({
  productId,
  initialLink = ""
}: {
  productId: string;
  initialLink?: string;
}) {
  const router = useRouter();
  const [link, setLink] = useState(initialLink);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit() {
    setLoading(true);
    setMessage("");
    setError("");
    const response = await fetch(`/api/products/${productId}/manual-ml-link`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ link })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      setError(data.error || "Não foi possível buscar esse link.");
      setLoading(false);
      return;
    }
    setMessage(`Busca concluída: ${data.candidates || 0} candidato(s) encontrados. Atualizando tela...`);
    setLoading(false);
    router.refresh();
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-4 flex items-start gap-3">
        <div
          className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
          style={{ background: "color-mix(in srgb, var(--info) 14%, transparent)", color: "var(--info)" }}
        >
          <LinkIcon size={18} />
        </div>
        <div>
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Buscar fontes do produto</h2>
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Link do Mercado Livre" />
        <Button variant="secondary" onClick={submit} disabled={loading || !link.trim()}>
          <Search size={16} /> {loading ? "Buscando..." : "Buscar"}
        </Button>
      </div>
      {message && <p className="mt-3 text-sm font-medium" style={{ color: "var(--ok)" }}>{message}</p>}
      {error && <p className="mt-3 rounded-card px-3 py-2 text-sm font-medium" style={{ background: "color-mix(in srgb, var(--danger) 12%, transparent)", color: "var(--danger)" }}>{error}</p>}
    </Panel>
  );
}
