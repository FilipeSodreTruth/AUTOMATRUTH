"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { ManualPriceGrid, type ManualPriceGridProduct } from "@/components/ManualPriceGrid";
import { TikTokSimulateProductModal } from "@/components/TikTokSimulateProductModal";
import { parseBrazilianNumber } from "@/lib/utils";

export function TikTokPricingPanel({
  projectId,
  manualPricingProducts
}: {
  projectId: string;
  manualPricingProducts: ManualPriceGridProduct[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"margin" | "manual">("margin");
  const [marginPercent, setMarginPercent] = useState("20");
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState("0");
  const [extraPercent, setExtraPercent] = useState("0");
  const [extraFixedFee, setExtraFixedFee] = useState("0");
  const [generationLoading, setGenerationLoading] = useState(false);
  const [generationMessage, setGenerationMessage] = useState("");
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const generationEpochRef = useRef(0);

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
        setGenerationMessage(`Valor desejado inválido para "${product.name}".`);
        return null;
      }
      payload[product.id] = parsed;
    }
    if (Object.keys(payload).length === 0) {
      setGenerationMessage("Nenhum valor desejado válido informado.");
      return null;
    }
    return payload;
  }

  async function generate() {
    if (generationLoading) {
      return;
    }
    const body: Record<string, unknown> = {
      taxPercent: Number(taxPercent),
      extraPercent: Number(extraPercent),
      extraFixedFee: Number(extraFixedFee)
    };
    if (mode === "manual") {
      const manualPricesPayload = buildManualPricesPayload();
      if (!manualPricesPayload) return;
      body.mode = "manual";
      body.manualPrices = manualPricesPayload;
    } else {
      body.marginPercent = Number(marginPercent);
    }

    const generationEpoch = ++generationEpochRef.current;
    setGenerationLoading(true);
    setGenerationMessage("Gerando preços TikTok Shop...");
    try {
      const response = await fetch(
        `/api/projects/${projectId}/generate-tiktok-prices`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Falha ao gerar preços TikTok Shop.");
      }
      if (generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(
        `Sucesso: ${data.priced}. Pulados: ${data.skipped}. Falhas: ${data.failed}.`
      );
      router.refresh();
    } catch (error) {
      if (generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(
        error instanceof Error ? error.message : "Falha ao gerar preços TikTok Shop."
      );
    } finally {
      if (generationEpoch === generationEpochRef.current) {
        setGenerationLoading(false);
      }
    }
  }

  return (
    <section
      className="border-y py-4"
      style={{ borderColor: "var(--line)" }}
      aria-labelledby="tiktok-pricing-rules-title"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2
          id="tiktok-pricing-rules-title"
          className="text-base font-semibold"
          style={{ color: "var(--ink)" }}
        >
          Regras desta rodada
        </h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          Aplique a margem e os encargos do TikTok Shop.
        </p>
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
          <NumberField
            label="Margem %"
            value={marginPercent}
            onChange={setMarginPercent}
          />
        )}
        <NumberField
          label="Imposto %"
          value={taxPercent}
          onChange={setTaxPercent}
        />
        <NumberField
          label="Encargo extra %"
          value={extraPercent}
          onChange={setExtraPercent}
        />
        <NumberField
          label="Encargo extra R$"
          value={extraFixedFee}
          onChange={setExtraFixedFee}
        />
        <Button
          onClick={generate}
          disabled={generationLoading}
        >
          <SlidersHorizontal size={16} />
          {generationLoading ? "Gerando..." : "Gerar precificação TikTok Shop"}
        </Button>
        <Button variant="secondary" onClick={() => setSimulatorOpen(true)}>
          Simular produto
        </Button>
      </div>
      <ManualPriceGrid
        products={manualPricingProducts}
        prices={manualPrices}
        onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
        showDesiredPrice={mode === "manual"}
      />
      {generationMessage && (
        <p
          className="mt-3 text-sm font-medium"
          role="status"
          style={{ color: "var(--ink)" }}
        >
          {generationMessage}
        </p>
      )}
      {simulatorOpen && (
        <TikTokSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />
      )}
    </section>
  );
}

function NumberField({
  label,
  value,
  onChange
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
      {label}
      <Input
        className="mt-1 h-9 w-24 tabular-nums"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode="decimal"
      />
    </label>
  );
}
