"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { ManualPriceGrid, type ManualPriceGridProduct } from "@/components/ManualPriceGrid";
import { ShopeeSimulateProductModal } from "@/components/ShopeeSimulateProductModal";
import { parseBrazilianNumber } from "@/lib/utils";

type ShopeeSellerType = "cnpj" | "cpf_under_450" | "cpf_over_450";

type MarketplaceConfig = {
  marketplace: string;
  blingStoreId: string | null;
  sellerType: string | null;
};

const sellerTypes = new Set<ShopeeSellerType>([
  "cnpj",
  "cpf_under_450",
  "cpf_over_450"
]);

function normalizeSellerType(value: string | null | undefined): ShopeeSellerType {
  return sellerTypes.has(value as ShopeeSellerType)
    ? value as ShopeeSellerType
    : "cnpj";
}

export function ShopeePricingPanel({
  projectId,
  manualPricingProducts
}: {
  projectId: string;
  manualPricingProducts: ManualPriceGridProduct[];
}) {
  const router = useRouter();
  const [sellerType, setSellerType] = useState<ShopeeSellerType>("cnpj");
  const [blingStoreId, setBlingStoreId] = useState<string | null>(null);
  const [mode, setMode] = useState<"margin" | "manual">("margin");
  const [marginPercent, setMarginPercent] = useState("20");
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState("0");
  const [extraPercent, setExtraPercent] = useState("0");
  const [extraFixedFee, setExtraFixedFee] = useState("0");
  const [configLoading, setConfigLoading] = useState(true);
  const [configSaving, setConfigSaving] = useState(false);
  const [configReady, setConfigReady] = useState(false);
  const [generationLoading, setGenerationLoading] = useState(false);
  const [configMessage, setConfigMessage] = useState("");
  const [generationMessage, setGenerationMessage] = useState("");
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const configEpochRef = useRef(0);
  const generationEpochRef = useRef(0);

  useEffect(() => {
    const configEpoch = ++configEpochRef.current;
    ++generationEpochRef.current;
    const controller = new AbortController();

    setSellerType("cnpj");
    setBlingStoreId(null);
    setConfigLoading(true);
    setConfigSaving(false);
    setConfigReady(false);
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
          throw new Error(data.error || "Falha ao carregar a configuração Shopee.");
        }
        if (
          controller.signal.aborted ||
          configEpoch !== configEpochRef.current
        ) {
          return;
        }
        const config = (data.configs as MarketplaceConfig[] | undefined)
          ?.find((item) => item.marketplace === "shopee");
        if (config) {
          setSellerType(normalizeSellerType(config.sellerType));
          setBlingStoreId(config.blingStoreId);
        }
        setConfigReady(true);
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
            : "Falha ao carregar a configuração Shopee."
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

  async function updateSellerType(next: ShopeeSellerType) {
    if (
      configLoading ||
      configSaving ||
      !configReady ||
      generationLoading ||
      next === sellerType
    ) {
      return;
    }
    if (!blingStoreId) {
      setConfigMessage(
        "Configure a loja Shopee do projeto antes de salvar o tipo de vendedor."
      );
      return;
    }

    const configEpoch = configEpochRef.current;
    setConfigSaving(true);
    setConfigReady(false);
    setConfigMessage("");
    try {
      const response = await fetch(
        `/api/projects/${projectId}/marketplace-config/shopee`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ blingStoreId, sellerType: next })
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Falha ao salvar o tipo de vendedor.");
      }
      if (configEpoch !== configEpochRef.current) return;
      setSellerType(next);
      setConfigMessage("Tipo de vendedor salvo.");
      router.refresh();
    } catch (error) {
      if (configEpoch !== configEpochRef.current) return;
      setConfigMessage(
        error instanceof Error
          ? error.message
          : "Falha ao salvar o tipo de vendedor."
      );
    } finally {
      if (configEpoch === configEpochRef.current) {
        setConfigSaving(false);
        setConfigReady(true);
      }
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
    if (
      configLoading ||
      configSaving ||
      !configReady ||
      generationLoading
    ) {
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

    const configEpoch = configEpochRef.current;
    const generationEpoch = ++generationEpochRef.current;
    setGenerationLoading(true);
    setGenerationMessage("Gerando preços Shopee...");
    try {
      const response = await fetch(
        `/api/projects/${projectId}/generate-shopee-prices`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Falha ao gerar preços Shopee.");
      }
      if (
        configEpoch !== configEpochRef.current ||
        generationEpoch !== generationEpochRef.current
      ) {
        return;
      }
      setGenerationMessage(
        `Sucesso: ${data.priced}. Pulados: ${data.skipped}. Falhas: ${data.failed}.`
      );
      router.refresh();
    } catch (error) {
      if (
        configEpoch !== configEpochRef.current ||
        generationEpoch !== generationEpochRef.current
      ) {
        return;
      }
      setGenerationMessage(
        error instanceof Error ? error.message : "Falha ao gerar preços Shopee."
      );
    } finally {
      if (
        configEpoch === configEpochRef.current &&
        generationEpoch === generationEpochRef.current
      ) {
        setGenerationLoading(false);
      }
    }
  }

  return (
    <section
      className="border-y py-4"
      style={{ borderColor: "var(--line)" }}
      aria-labelledby="shopee-pricing-rules-title"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2
          id="shopee-pricing-rules-title"
          className="text-base font-semibold"
          style={{ color: "var(--ink)" }}
        >
          Regras desta rodada
        </h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          Aplique o tipo de vendedor, a margem e os encargos da Shopee.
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
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo de vendedor
          <Select
            className="mt-1 h-9 w-64"
            value={sellerType}
            disabled={
              configLoading ||
              configSaving ||
              !configReady ||
              generationLoading
            }
            onChange={(event) => {
              void updateSellerType(event.target.value as ShopeeSellerType);
            }}
          >
            <option value="cnpj">CNPJ</option>
            <option value="cpf_under_450">CPF até 450 pedidos em 90 dias</option>
            <option value="cpf_over_450">CPF acima de 450 pedidos em 90 dias</option>
          </Select>
        </label>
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
          disabled={
            generationLoading ||
            configLoading ||
            configSaving ||
            !configReady
          }
        >
          <SlidersHorizontal size={16} />
          {generationLoading ? "Gerando..." : "Gerar precificação Shopee"}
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
      {simulatorOpen && (
        <ShopeeSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />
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
