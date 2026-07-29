"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Button, Input } from "@/components/ui";

type MarketplaceConfig = {
  marketplace: string;
  blingStoreId: string | null;
};

export function TikTokPricingPanel({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [blingStoreId, setBlingStoreId] = useState<string | null>(null);
  const [marginPercent, setMarginPercent] = useState("20");
  const [taxPercent, setTaxPercent] = useState("0");
  const [extraPercent, setExtraPercent] = useState("0");
  const [extraFixedFee, setExtraFixedFee] = useState("0");
  const [configLoading, setConfigLoading] = useState(true);
  const [generationLoading, setGenerationLoading] = useState(false);
  const [configMessage, setConfigMessage] = useState("");
  const [generationMessage, setGenerationMessage] = useState("");
  const configEpochRef = useRef(0);
  const generationEpochRef = useRef(0);

  useEffect(() => {
    const configEpoch = ++configEpochRef.current;
    ++generationEpochRef.current;
    const controller = new AbortController();

    setBlingStoreId(null);
    setConfigLoading(true);
    setGenerationLoading(false);
    setConfigMessage("");
    setGenerationMessage("");

    async function loadConfig() {
      try {
        const response = await fetch(
          `/api/projects/${projectId}/marketplace-config`,
          { signal: controller.signal }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
          throw new Error(data.error || "Falha ao carregar a configuração TikTok Shop.");
        }
        if (
          controller.signal.aborted ||
          configEpoch !== configEpochRef.current
        ) {
          return;
        }
        const config = (data.configs as MarketplaceConfig[] | undefined)
          ?.find((item) => item.marketplace === "tiktok");
        if (config) setBlingStoreId(config.blingStoreId);
      } catch (error) {
        if (
          controller.signal.aborted ||
          configEpoch !== configEpochRef.current
        ) {
          return;
        }
        setConfigMessage(
          error instanceof Error
            ? error.message
            : "Falha ao carregar a configuração TikTok Shop."
        );
      } finally {
        if (
          !controller.signal.aborted &&
          configEpoch === configEpochRef.current
        ) {
          setConfigLoading(false);
        }
      }
    }
    void loadConfig();
    return () => {
      controller.abort();
    };
  }, [projectId]);

  async function generate() {
    if (configLoading || generationLoading || !blingStoreId) {
      if (!configLoading && !blingStoreId) {
        setGenerationMessage(
          "Configure o canal do Bling pra este projeto antes de gerar preços TikTok Shop."
        );
      }
      return;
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
          body: JSON.stringify({
            marginPercent: Number(marginPercent),
            taxPercent: Number(taxPercent),
            extraPercent: Number(extraPercent),
            extraFixedFee: Number(extraFixedFee)
          })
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

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <NumberField
          label="Margem %"
          value={marginPercent}
          onChange={setMarginPercent}
        />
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
          disabled={generationLoading || configLoading}
        >
          <SlidersHorizontal size={16} />
          {generationLoading ? "Gerando..." : "Gerar precificação TikTok Shop"}
        </Button>
      </div>
      {configMessage && (
        <p
          className="mt-3 text-sm font-medium"
          role="status"
          style={{ color: "var(--ink)" }}
        >
          {configMessage}
        </p>
      )}
      {generationMessage && (
        <p
          className="mt-3 text-sm font-medium"
          role="status"
          style={{ color: "var(--ink)" }}
        >
          {generationMessage}
        </p>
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
