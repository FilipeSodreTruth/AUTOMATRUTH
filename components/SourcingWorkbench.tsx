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
      <div className="inline-flex w-fit rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-sm">
        <button
          onClick={() => setTab("lista")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${tab === "lista" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
        >
          <List size={15} /> Lista (planilha)
        </button>
        <button
          onClick={() => setTab("um")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${tab === "um" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
        >
          <Search size={15} /> Testar 1 produto
        </button>
      </div>
      {tab === "lista" ? <SourcingBatchPanel /> : <SourcingTester />}
    </div>
  );
}
