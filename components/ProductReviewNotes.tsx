"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { NoteList } from "@/app/portal/Review";
import { Button } from "@/components/ui";
import { Panel } from "@/components/hud";
import type { ReviewNoteView } from "@/lib/review-phase";

// Apontamentos em aberto deste produto, no topo da tela de quem corrige.
export function ProductReviewNotes({ projectId, notes }: { projectId: string; notes: ReviewNoteView[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!notes.length) return null;
  return <Panel variant="flat" className="p-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Ajustes pedidos na revisão</h2>
      {notes.some(n => n.origin === "cliente") ? (
        <Button variant="ghost" disabled={busy} onClick={async () => {
          setBusy(true);
          const response = await fetch("/api/projects/select", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId })
          }).catch(() => null);
          if (response?.ok) window.location.assign("/products?f=ajustes-cliente");
          else { setError("Não foi possível abrir o projeto."); setBusy(false); }
        }}>Ver ajustes em Produtos</Button>
      ) : <a className="text-sm underline" href={`/revisao/${projectId}`}>Ver todos do projeto</a>}
    </div>
    <NoteList notes={notes} role="equipe" busy={busy} act={async (body) => {
      setBusy(true);
      setError("");
      const data = await fetch(`/revisao/${projectId}/acoes`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      }).then((r) => r.json()).catch(() => ({}));
      setBusy(false);
      if (data.ok) router.refresh(); else setError(data.error || "Não foi possível salvar. Tente de novo.");
      return !!data.ok;
    }}/>
    {error && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
  </Panel>;
}
