"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, List, Loader2 } from "lucide-react";

export function ProductsViewTabs({ view }: { view: "sheet" | "list" }) {
  const router = useRouter();
  const [opening, setOpening] = useState<"sheet" | "list" | null>(null);
  const navigating = useRef(false);
  useEffect(() => { navigating.current = false; setOpening(null); }, [view]);

  function navigate(next: "sheet" | "list") {
    if (navigating.current || next === view) return;
    if (!window.dispatchEvent(new Event("catalog:before-navigate", { cancelable: true }))) return;
    navigating.current = true;
    setOpening(next);
    // Botoes nao acionam o comportamento de links que abre outra guia com Ctrl/Cmd.
    router.push(next === "list" ? "/products" : "/products?view=sheet");
  }

  return <nav aria-label="Visualização dos produtos" aria-busy={opening !== null} className="mb-5 inline-flex rounded-lg border p-0.5" style={{ borderColor: "var(--line)" }}>
    {(["list", "sheet"] as const).map(next => <button key={next} type="button" aria-pressed={view === next} disabled={opening !== null || view === next}
      onClick={() => navigate(next)} className="focus-ring inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium"
      style={view === next ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)", cursor: opening ? "wait" : "pointer" }}>
      {opening === next ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : next === "list" ? <List size={15} aria-hidden="true" /> : <FileSpreadsheet size={15} aria-hidden="true" />}
      {opening === next ? next === "list" ? "Abrindo lista…" : "Abrindo planilha…" : next === "list" ? "Lista" : "Planilha"}
    </button>)}
  </nav>;
}
