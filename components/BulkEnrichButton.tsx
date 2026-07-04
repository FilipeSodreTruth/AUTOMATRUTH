"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui";

interface QueueItem {
  id: string;
  name: string;
}

// Preenche dados faltantes da planilha em LOTE: percorre os produtos do projeto,
// um por um (cada um e uma requisicao, evitando timeout da IA), aplicando o que
// vem do anuncio + estimativa da IA. Estimativas entram marcadas para revisao.
export function BulkEnrichButton({ products }: { products: QueueItem[] }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [applied, setApplied] = useState(0);
  const [current, setCurrent] = useState("");
  const [message, setMessage] = useState("");
  const stopRef = useRef(false);

  async function run() {
    if (!products.length) {
      setMessage("Nenhum produto no projeto.");
      return;
    }
    const ok = window.confirm(
      `Preencher dados faltantes de ${products.length} produto(s)? O que vier do anuncio entra direto; o que faltar a IA estima (marcado como estimado). Nao sobrescreve o que ja esta preenchido.`
    );
    if (!ok) return;

    stopRef.current = false;
    setRunning(true);
    setDone(0);
    setApplied(0);
    setMessage("");
    let total = 0;

    for (let i = 0; i < products.length; i++) {
      if (stopRef.current) break;
      const product = products[i];
      setCurrent(product.name);
      try {
        const proposalRes = await fetch(`/api/products/${product.id}/enrich`);
        const proposalData = await proposalRes.json().catch(() => ({}));
        const accepted = proposalRes.ok && proposalData.ok ? proposalData.proposals || [] : [];
        if (accepted.length) {
          const applyRes = await fetch(`/api/products/${product.id}/enrich`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ accepted })
          });
          const applyData = await applyRes.json().catch(() => ({}));
          if (applyRes.ok && applyData.ok) total += applyData.applied || 0;
        }
      } catch {
        // falha em um produto nao interrompe o lote
      }
      setDone(i + 1);
      setApplied(total);
    }

    setRunning(false);
    setCurrent("");
    setMessage(
      stopRef.current
        ? `Interrompido. ${total} campo(s) preenchido(s).`
        : `Concluido ✔ ${total} campo(s) preenchido(s) em ${products.length} produto(s).`
    );
    router.refresh();
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {!running ? (
        <Button type="button" variant="secondary" onClick={run}>
          <Wand2 size={15} /> Preencher dados faltantes (lote)
        </Button>
      ) : (
        <div className="flex items-center gap-3">
          <span className="text-sm" style={{ color: "var(--muted)" }}>
            <Loader2 size={14} className="mr-1 inline animate-spin" />
            {done}/{products.length} · {applied} preenchidos {current ? `· ${current}` : ""}
          </span>
          <Button type="button" variant="ghost" onClick={() => (stopRef.current = true)}>
            Parar
          </Button>
        </div>
      )}
      <p className="text-xs" style={{ color: "var(--muted)" }}>Completa peso, medidas, NCM, marca e GTIN vazios. Estimativas da IA entram marcadas; revise antes de exportar.</p>
      {message && <p className="text-xs font-medium" style={{ color: "var(--ok)" }}>{message}</p>}
    </div>
  );
}
