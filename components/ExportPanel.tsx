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
      <h2 className="text-base font-semibold">Exportacao</h2>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Status atual: <span className="font-medium text-slate-900 dark:text-slate-100">{latestExportStatus ?? "pendente"}</span></p>
      <Button className="mt-4" onClick={exportProduct}>Marcar como pronto e enviar ao n8n</Button>
    </Card>
  );
}
