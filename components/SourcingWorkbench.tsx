"use client";

import { useState } from "react";
import { List, Search } from "lucide-react";
import { SourcingBatchPanel } from "@/components/SourcingBatchPanel";
import { SourcingTester } from "@/components/SourcingTester";

// Junta os dois modos: LISTA (planilha em lote, principal) e TESTAR 1 produto.
export function SourcingWorkbench() {
  const [tab, setTab] = useState<"lista" | "um">("lista");
  return (
    <div className="grid gap-4">
      <div className="inline-flex w-fit rounded-full border p-0.5 text-sm" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
        <button
          onClick={() => setTab("lista")}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium"
          style={tab === "lista" ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}
        >
          <List size={15} /> Lista (planilha)
        </button>
        <button
          onClick={() => setTab("um")}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium"
          style={tab === "um" ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}
        >
          <Search size={15} /> Testar 1 produto
        </button>
      </div>
      {tab === "lista" ? <SourcingBatchPanel /> : <SourcingTester />}
    </div>
  );
}
