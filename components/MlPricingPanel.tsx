"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Tags } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { Panel } from "@/components/hud";

export function MlPricingPanel({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [marginPercent, setMarginPercent] = useState("20");
  const [taxPercent, setTaxPercent] = useState("0");
  const [reputation, setReputation] = useState("verde");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function generate() {
    setLoading(true);
    setMessage("Gerando precos ML (consulta comissao + concorrentes + custo de envio por produto)... pode levar alguns minutos.");
    try {
      const response = await fetch(`/api/projects/${projectId}/generate-ml-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ marginPercent: Number(marginPercent), taxPercent: Number(taxPercent), reputation })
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
    <Panel variant="flat" className="mb-6 p-5">
      <div className="mb-3 flex items-center gap-2">
        <Tags size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Precos Mercado Livre</h2>
      </div>
      <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
        Calcula o preco de venda ideal de cada produto (custo + margem + comissao do ML + custo de envio pela tabela oficial).
        Precisa da coluna <b>Custo</b> e do <b>peso</b> na planilha. Baixe depois a planilha com a coluna <b>Preco ML</b>.
      </p>
      <div className="flex flex-wrap items-end gap-3">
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
        <Button onClick={generate} disabled={loading}>
          <Tags size={16} /> {loading ? "Gerando..." : "Gerar precos ML"}
        </Button>
        <a
          className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          href={`/api/projects/${projectId}/price-sheet`}
        >
          <Download size={16} /> Baixar planilha com Preco ML
        </a>
      </div>
      {message && <p className="mt-3 text-sm font-medium" style={{ color: "var(--ink)" }}>{message}</p>}
    </Panel>
  );
}
