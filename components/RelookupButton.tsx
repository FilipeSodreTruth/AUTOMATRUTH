"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui";

interface QueueItem {
  id: string;
  name: string;
}

// Re-roda a busca do ML em LOTE nos produtos do projeto (a partir do que ja esta
// salvo - nao precisa da planilha). Atualiza so os candidatos da API; PULA os
// que ja tem anuncio confirmado (preserva a curadoria). Util para projetos
// antigos onde o link /up/ nao casava antes do fix.
export function RelookupButton({ products }: { products: QueueItem[] }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [current, setCurrent] = useState("");
  const [tally, setTally] = useState({ matched: 0, skipped: 0, failed: 0 });
  const [message, setMessage] = useState("");
  const stopRef = useRef(false);

  async function run() {
    if (!products.length) {
      setMessage("Nenhum produto no projeto.");
      return;
    }
    const ok = window.confirm(
      `Re-rodar a busca do Mercado Livre em ${products.length} produto(s)? Atualiza os candidatos (inclui os links /up/ que antes nao casavam) e PRESERVA o que ja foi curado — produtos com anuncio confirmado sao pulados.`
    );
    if (!ok) return;

    stopRef.current = false;
    setRunning(true);
    setDone(0);
    setMessage("");
    const acc = { matched: 0, skipped: 0, failed: 0 };

    for (let i = 0; i < products.length; i++) {
      if (stopRef.current) break;
      const product = products[i];
      setCurrent(product.name);
      try {
        const res = await fetch(`/api/products/${product.id}/relookup`, { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          if (data.skipped) acc.skipped += 1;
          else acc.matched += 1;
        } else {
          acc.failed += 1;
        }
      } catch {
        acc.failed += 1;
      }
      setDone(i + 1);
      setTally({ ...acc });
    }

    setRunning(false);
    setCurrent("");
    setMessage(
      `${stopRef.current ? "Interrompido" : "Concluido"} — ${acc.matched} atualizado(s), ${acc.skipped} pulado(s) (confirmado/sem dados), ${acc.failed} com erro.`
    );
    router.refresh();
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {!running ? (
        <Button variant="secondary" onClick={run}>
          <RefreshCw size={16} /> Re-rodar busca do ML ({products.length})
        </Button>
      ) : (
        <div className="flex items-center gap-3">
          <span className="text-sm" style={{ color: "var(--muted)" }}>
            <Loader2 size={14} className="mr-1 inline animate-spin" />
            {done}/{products.length} · {tally.matched} ok · {tally.skipped} pulados · {tally.failed} erro {current ? `· ${current}` : ""}
          </span>
          <Button variant="ghost" onClick={() => (stopRef.current = true)}>
            Parar
          </Button>
        </div>
      )}
      <p className="text-xs" style={{ color: "var(--muted)" }}>Atualiza candidatos (inclui /up/); preserva a curadoria e pula os anuncios ja confirmados.</p>
      {message && <p className="text-xs font-medium" style={{ color: "var(--ok)" }}>{message}</p>}
    </div>
  );
}
