"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, SlidersHorizontal } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";

export function MlPricingPanel({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [marginPercent, setMarginPercent] = useState("20");
  const [taxPercent, setTaxPercent] = useState("0");
  const [reputation, setReputation] = useState("verde");
  const [listingType, setListingType] = useState("Classico");
  const [freeShippingPreference, setFreeShippingPreference] = useState("automatic");
  const [logisticType, setLogisticType] = useState("drop_off");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function generate() {
    setLoading(true);
    setMessage("Gerando precos ML (consulta comissao + concorrentes + custo de envio por produto)... pode levar alguns minutos.");
    try {
      const response = await fetch(`/api/projects/${projectId}/generate-ml-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ marginPercent: Number(marginPercent), taxPercent: Number(taxPercent), reputation, listingType, freeShippingPreference, logisticType })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar precos.");
      setMessage(`Precos gerados: ${data.priced}. Sem custo (pulados): ${data.skipped}. Falhas: ${data.failed}.`);
      router.refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Falha ao gerar precos.");
    } finally {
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
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Margem %
          <Input className="mt-1 h-9 w-24 tabular-nums" value={marginPercent} onChange={(e) => setMarginPercent(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Imposto %
          <Input className="mt-1 h-9 w-24 tabular-nums" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} inputMode="decimal" />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Reputacao
          <Select className="mt-1 h-9 w-44" value={reputation} onChange={(e) => setReputation(e.target.value)}>
            <option value="verde">Verde / Sem reputacao</option>
            <option value="amarelo">Amarela</option>
            <option value="laranja_vermelho">Laranja / Vermelha</option>
          </Select>
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Tipo de anúncio
          <Select className="mt-1 h-9 w-36" value={listingType} onChange={(e) => setListingType(e.target.value)}>
            <option value="Classico">Clássico</option>
            <option value="Premium">Premium</option>
          </Select>
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Frete para o comprador
          <Select className="mt-1 h-9 w-72" value={freeShippingPreference} onChange={(e) => setFreeShippingPreference(e.target.value)}>
            <option value="automatic">Obrigatório a partir de R$ 79,90</option>
            <option value="always">Frete grátis em todos os preços</option>
          </Select>
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Logística ML
          <Select className="mt-1 h-9 w-40" value={logisticType} onChange={(e) => setLogisticType(e.target.value)}>
            <option value="drop_off">Agência (Drop Off)</option>
            <option value="cross_docking">Coleta (Cross Docking)</option>
            <option value="xd_drop_off">Agência XD</option>
            <option value="fulfillment">Full</option>
            <option value="self_service">Flex</option>
          </Select>
        </label>
        <Button onClick={generate} disabled={loading}>
          <SlidersHorizontal size={16} /> {loading ? "Gerando..." : "Gerar precificação"}
        </Button>
        <a
          className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          href={`/api/projects/${projectId}/price-sheet`}
        >
          <Download size={16} /> Baixar planilha com Preço ML
        </a>
      </div>
      {message && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{message}</p>}
    </section>
  );
}
