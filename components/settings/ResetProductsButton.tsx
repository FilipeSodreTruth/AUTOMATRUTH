"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui";

export function ResetProductsButton({ projectName }: { projectName: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function run() {
    setBusy(true);
    setMessage("Limpando produtos e logs da fila...");
    const response = await fetch("/api/curation/products/reset", { method: "POST" });
    const data = await response.json();
    setMessage(`Reset concluído. Produtos removidos: ${data.products ?? 0}. Logs removidos: ${data.webhookLogs ?? 0}.`);
    setBusy(false);
    setOpen(false);
    window.location.reload();
  }

  return (
    <div>
      <Button variant="danger" onClick={() => setOpen(true)}>Resetar produtos do projeto</Button>
      <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
        Remove todos os produtos, candidatos, textos e imagens do projeto atual. Não tem como desfazer.
      </p>
      {message && <p className="mt-2 text-sm font-medium" style={{ color: "var(--ink)" }}>{message}</p>}
      <ConfirmDialog
        open={open}
        title="Resetar produtos"
        tone="danger"
        description={<>Remover <b>todos</b> os produtos do projeto <b>{projectName}</b> (candidatos, textos e imagens junto)? Só afeta este projeto e <b>não tem como desfazer</b>.</>}
        confirmLabel="Resetar tudo"
        requireText={projectName}
        busy={busy}
        onConfirm={run}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
