"use client";

import { Button, Card } from "@/components/ui";

export function ExportPanel({ productId, latestExportStatus }: { productId: string; latestExportStatus?: string }) {
  async function exportProduct() {
    await fetch(`/api/n8n/products/${productId}/export`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target: "bling" })
    });
    window.location.reload();
  }

  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold">Exportação</h2>
      <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>Status atual: <span className="font-medium" style={{ color: "var(--ink)" }}>{latestExportStatus ?? "pendente"}</span></p>
      <Button className="mt-4" onClick={exportProduct}>Marcar como pronto e enviar ao n8n</Button>
    </Card>
  );
}
