"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, SlidersHorizontal } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { ManualPriceGrid, type ManualPriceGridProduct } from "@/components/ManualPriceGrid";
import { MlSimulateProductModal } from "@/components/MlSimulateProductModal";
import { parseBrazilianNumber } from "@/lib/utils";

export type MlPricingPanelDefaults = {
  marginPercent?: number | null;
  taxPercent?: number | null;
  extraPercent?: number | null;
  extraFixedFee?: number | null;
  reputation?: string | null;
  buyerFreeShipping?: boolean | null;
};

function formatDefault(value: number | null | undefined, fallback: string) {
  return value != null && Number.isFinite(value) ? String(value) : fallback;
}

export function MlPricingPanel({
  projectId,
  defaults,
  manualPricingProducts,
  focusedProductId = null
}: {
  projectId: string;
  defaults?: MlPricingPanelDefaults;
  manualPricingProducts: ManualPriceGridProduct[];
  focusedProductId?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"margin" | "manual">(() => focusedProductId ? "manual" : "margin");
  const [marginPercent, setMarginPercent] = useState(
    () => formatDefault(defaults?.marginPercent, "20")
  );
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState(
    () => formatDefault(defaults?.taxPercent, "0")
  );
  const [extraPercent, setExtraPercent] = useState(
    () => formatDefault(defaults?.extraPercent, "0")
  );
  const [extraFixedFee, setExtraFixedFee] = useState(
    () => formatDefault(defaults?.extraFixedFee, "0")
  );
  const [reputation, setReputation] = useState(defaults?.reputation || "verde");
  const [shippingType, setShippingType] = useState(
    defaults?.buyerFreeShipping ? "gratis" : "pago"
  );
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; total: number } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // A rodada roda em segundo plano no servidor - o POST devolve na hora com o
  // runId e o poll aqui e que acompanha "X de Y processados" ate terminar.
  // Sem isso, uma rodada de 3-6min parecia travada sem nenhum feedback.
  async function pollRun(runId: string) {
    try {
      const response = await fetch(`/api/pricing/runs?id=${runId}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) return;
      setProgress({ processed: data.processedRows, total: data.totalRows });
      if (data.status === "processing") return;
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      setMessage(
        `Preços gerados: ${data.okRows}. Pulados: ${data.skippedRows}. Falhas: ${data.errorRows}.`
      );
      setProgress(null);
      setLoading(false);
      router.refresh();
    } catch {
      /* silencioso - e um poll, tenta de novo no proximo tick */
    }
  }

  function buildManualPricesPayload(): Record<string, number> | null {
    const payload: Record<string, number> = {};
    for (const product of manualPricingProducts) {
      const raw = manualPrices[product.id];
      // Linha nao editada pelo usuario: a grade ja mostra o preco padrao
      // (atual/sugerido) pre-preenchido no input, entao "nao mexi" tem que
      // valer esse preco - senao todo produto que o usuario nao retocou vira
      // "sem preco manual" mesmo com um preco visivel na tela.
      if (raw == null || raw.trim() === "") {
        if (product.defaultPrice != null && Number.isFinite(product.defaultPrice) && product.defaultPrice > 0) {
          payload[product.id] = product.defaultPrice;
        }
        continue;
      }
      const parsed = parseBrazilianNumber(raw);
      if (parsed == null || parsed <= 0) {
        setMessage(`Valor desejado inválido para "${product.name}".`);
        return null;
      }
      payload[product.id] = parsed;
    }
    if (Object.keys(payload).length === 0) {
      setMessage("Nenhum valor desejado válido informado.");
      return null;
    }
    return payload;
  }

  async function generate() {
    const body: Record<string, unknown> = {
      taxPercent: inputNumber(taxPercent),
      extraPercent: inputNumber(extraPercent),
      extraFixedFee: inputNumber(extraFixedFee),
      reputation,
      buyerFreeShipping: shippingType === "gratis"
    };
    if (mode === "manual") {
      const manualPricesPayload = buildManualPricesPayload();
      if (!manualPricesPayload) return;
      body.mode = "manual";
      body.manualPrices = manualPricesPayload;
    } else {
      body.marginPercent = inputNumber(marginPercent);
    }

    setLoading(true);
    setProgress(null);
    setMessage("Gerando preços com comissão e custo de envio cotados na API oficial do Mercado Livre...");
    try {
      const response = await fetch(`/api/projects/${projectId}/generate-ml-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar precos.");
      setProgress({ processed: 0, total: data.total });
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => pollRun(data.runId), 2000);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Falha ao gerar precos.");
      setLoading(false);
    }
  }

  return (
    <section className="border-y py-4" style={{ borderColor: "var(--line)" }} aria-labelledby="pricing-rules-title">
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2 id="pricing-rules-title" className="text-base font-semibold" style={{ color: "var(--ink)" }}>Regras desta rodada</h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>Aplique margem, imposto e custos oficiais do Mercado Livre.</p>
      </div>
      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button
          type="button"
          onClick={() => setMode("margin")}
          className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}
        >
          Por margem
        </button>
        <button
          type="button"
          onClick={() => setMode("manual")}
          className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}
        >
          Por valor desejado
        </button>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        {mode === "margin" && (
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Margem %
            <Input className="mt-1 h-9 w-24 tabular-nums" value={marginPercent} onChange={(e) => setMarginPercent(e.target.value)} inputMode="decimal" />
          </label>
        )}
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Imposto %
          <Input className="mt-1 h-9 w-24 tabular-nums" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Encargo extra %
          <Input className="mt-1 h-9 w-28 tabular-nums" value={extraPercent} onChange={(e) => setExtraPercent(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Encargo extra R$
          <Input className="mt-1 h-9 w-28 tabular-nums" value={extraFixedFee} onChange={(e) => setExtraFixedFee(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Reputação
          <Select className="mt-1 h-9 w-44" value={reputation} onChange={(e) => setReputation(e.target.value)}>
            <option value="verde">Verde / Sem reputacao</option>
            <option value="amarelo">Amarela</option>
            <option value="laranja_vermelho">Laranja / Vermelha</option>
          </Select>
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo de envio
          <Select className="mt-1 h-9 w-48" value={shippingType} onChange={(e) => setShippingType(e.target.value)}>
            <option value="pago">Pago pelo comprador</option>
            <option value="gratis">Frete grátis</option>
          </Select>
        </label>
        <Button onClick={generate} disabled={loading}>
          <SlidersHorizontal size={16} /> {loading ? "Gerando..." : "Gerar precificação"}
        </Button>
        <Button variant="secondary" onClick={() => setSimulatorOpen(true)}>
          Simular produto
        </Button>
        <a
          className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          href={`/api/projects/${projectId}/price-sheet`}
        >
          <Download size={16} /> Baixar planilha com Preço ML
        </a>
      </div>
      <ManualPriceGrid
        products={manualPricingProducts}
        prices={manualPrices}
        focusedProductId={focusedProductId}
        onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
        showDesiredPrice={mode === "manual"}
      />
      {progress && (
        <div className="mt-3" role="status">
          <p className="text-sm font-medium tabular-nums" style={{ color: "var(--ink)" }}>
            {progress.processed} de {progress.total} produtos processados
          </p>
          <div className="mt-1 h-2 w-full max-w-md overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div
              className="h-full rounded-full transition-[width]"
              style={{
                width: `${progress.total ? Math.min(100, (progress.processed / progress.total) * 100) : 0}%`,
                background: "var(--neon)"
              }}
            />
          </div>
        </div>
      )}
      {message && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{message}</p>}
      {simulatorOpen && (
        <MlSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />
      )}
    </section>
  );
}

function inputNumber(value: string) {
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
}
