"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ScanBarcode } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Panel } from "@/components/hud";
import { Button, Input, Textarea } from "@/components/ui";

const LOW_STOCK_THRESHOLD = 50;

type WithdrawResult = { codes: string[]; requested: number; poolExhausted: boolean; failed: boolean };

// Tela de retirada de codigo de barra pro FILIPE liberar codigo pra uso fora
// do AutomaTruth - digita nome do projeto (texto livre) + quantidade,
// confirma, e recebe a lista pronta pra copiar. Gasto e permanente (mesma
// regra do resto do pool), por isso passa por ConfirmDialog antes.
export function BarcodeWithdrawalPanel({ availableCount }: { availableCount: number }) {
  const router = useRouter();
  const [projectName, setProjectName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<WithdrawResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const parsedQuantity = Number(quantity);
  const canSubmit = projectName.trim().length > 0 && Number.isInteger(parsedQuantity) && parsedQuantity >= 1;

  async function withdraw() {
    setConfirmOpen(false);
    setRunning(true);
    setError(null);
    setResult(null);
    setCopied(false);
    try {
      const response = await fetch("/api/products/barcode/withdraw", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectName: projectName.trim(), quantity: parsedQuantity })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao retirar códigos.");
      setResult({ codes: data.codes, requested: data.requested, poolExhausted: data.poolExhausted, failed: Boolean(data.failed) });
      setProjectName("");
      setQuantity("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao retirar códigos.");
    } finally {
      setRunning(false);
    }
  }

  async function copyAll() {
    if (!result) return;
    await navigator.clipboard.writeText(result.codes.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ScanBarcode size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Retirar códigos</h2>
      </div>
      <p
        className="mb-4 text-sm font-semibold"
        style={{ color: availableCount < LOW_STOCK_THRESHOLD ? "var(--warn)" : "var(--muted)" }}
      >
        {availableCount} código(s) disponível(is) no banco
        {availableCount < LOW_STOCK_THRESHOLD ? " — estoque baixo, considere comprar mais" : ""}
      </p>

      <div className="mb-4 grid gap-3 sm:grid-cols-[2fr_1fr]">
        <div>
          <label className="mb-1 block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Nome do projeto
          </label>
          <Input
            placeholder="Ex: Loja XPTO no Mercado Livre"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Quantidade
          </label>
          <Input
            type="number"
            min={1}
            placeholder="Ex: 20"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </div>
      </div>

      <Button onClick={() => setConfirmOpen(true)} disabled={!canSubmit || running}>
        Retirar códigos
      </Button>
      {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}

      {result && (
        <div className="mt-5">
          {result.failed && (
            <p className="mb-2 text-sm font-semibold" style={{ color: "var(--danger)" }}>
              A retirada falhou no meio do processo. Os {result.codes.length} código(s) abaixo já foram gastos
              permanentemente — NÃO repita a retirada sem antes conferir com o admin.
            </p>
          )}
          {result.poolExhausted ? (
            <p className="mb-2 text-sm font-semibold" style={{ color: "var(--warn)" }}>
              {result.codes.length} de {result.requested} códigos liberados — pool esgotou. Avise o admin pra importar mais.
            </p>
          ) : (
            <p className="mb-2 text-sm font-semibold" style={{ color: "var(--ok)" }}>
              {result.codes.length} código(s) liberado(s).
            </p>
          )}
          <Textarea className="min-h-32 font-mono" readOnly value={result.codes.join("\n")} />
          <Button variant="secondary" className="mt-2" onClick={copyAll}>
            {copied ? "Copiado!" : "Copiar tudo"}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Retirar códigos de barra"
        description={`Retirar ${parsedQuantity || 0} código(s) de barra para "${projectName.trim()}"? Essa ação não pode ser desfeita.`}
        confirmLabel="Retirar"
        busy={running}
        onConfirm={withdraw}
        onCancel={() => setConfirmOpen(false)}
      />
    </Panel>
  );
}
