import React from "react";
import { Loader2 } from "lucide-react";

const sheetColumns = ["Tipo de produto", "SKU pai", "Título do produto", "SKU", "GTIN", "Marca", "NCM", "Preço", "Estoque", "Custo", "Peso líquido", "Peso bruto", "Largura", "Altura", "Profundidade", "Status"];
const listColumns = ["Produto", "Status", "Categoria", "Ação"];

export function ProductsViewSkeleton({ view }: { view: "list" | "sheet" }) {
  const sheet = view === "sheet";
  const columns = sheet ? sheetColumns : listColumns;
  return (
    <div data-products-preview={view}>
      <div role="status" className="mb-4 flex items-center gap-2 text-sm" style={{ color: "var(--muted)" }}>
        <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden />
        {sheet ? "Carregando planilha…" : "Carregando lista…"}
      </div>
      <div aria-hidden className="overflow-hidden rounded-card border shadow-soft" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
        <div className="flex items-center justify-between gap-4 border-b p-4" style={{ borderColor: "var(--line)" }}>
          <div className="h-8 w-52 rounded-control motion-safe:animate-pulse" style={{ background: "var(--line)" }} />
          <div className="h-8 w-32 rounded-control motion-safe:animate-pulse" style={{ background: "var(--line)" }} />
        </div>
        <div className="overflow-x-auto">
          <table className={sheet ? "w-full min-w-[2200px] text-left text-xs" : "w-full min-w-[640px] text-left text-xs"}>
            <thead>
              <tr style={{ background: "var(--panel-inset)", color: "var(--muted)" }}>
                {columns.map((label) => <th key={label} className="whitespace-nowrap px-3 py-3 font-medium">{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 8 }, (_, row) => (
                <tr key={row} className="border-t" style={{ borderColor: "var(--line)" }}>
                  {columns.map((label, column) => (
                    <td key={label} className={sheet ? "px-3 py-2" : "px-3 py-5"}>
                      <div className={`rounded-control motion-safe:animate-pulse ${sheet ? "h-7" : "h-6"}`} style={{ background: "var(--line)", width: !sheet && column === 0 ? "85%" : "100%", opacity: row > 4 ? 0.5 : 0.8 }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
