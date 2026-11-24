"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui";
import { parseTableToCanonical } from "@/lib/spreadsheet-grid";

type SyncResult = {
  ok: boolean; total?: number; updated?: number; created?: number; failed?: number;
  linkedVariationsUpdated?: number; error?: string; missingColumns?: string[];
  results?: Array<{ ok: boolean; error?: string; rowIndex?: number }>;
};

// O ID exportado preserva o registro durante a troca de SKU. SKU do pai edita
// o vinculo da variacao; renomear o principal acompanha todas as filhas.
export function SheetToolbar({ isOlist = false }: { isOlist?: boolean } = {}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err" | "info"; text: string } | null>(null);

  async function onFile(file: File) {
    setBusy(true);
    setMsg({ type: "info", text: `Lendo "${file.name}"...` });
    try {
      const text = await file.text();
      const { rows } = parseTableToCanonical(text);
      if (!rows.length) {
        setMsg({ type: "err", text: "Nenhuma linha lida do arquivo. Confira se é um CSV com cabeçalho." });
        return;
      }
      setMsg({ type: "info", text: `Sincronizando ${rows.length} linha(s)... produtos novos passam pela busca no ML, pode levar um tempo.` });
      const res = await fetch("/api/products/sheet-sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rows })
      });
      const data: SyncResult = await res.json().catch(() => ({ ok: false }));
      if (!res.ok || !data.ok) {
        const extra = data.missingColumns?.length ? ` Faltam colunas: ${data.missingColumns.join(", ")}.` : "";
        setMsg({ type: "err", text: (data.error || "Falha ao sincronizar.") + extra });
        return;
      }
      const failures = (data.results ?? []).filter(result => !result.ok && result.error).slice(0, 3)
        .map(result => `${result.rowIndex ? `Linha ${result.rowIndex}: ` : ""}${result.error}`).join(" ");
      setMsg({
        type: data.failed ? "err" : "ok",
        text: `Pronto: ${data.updated ?? 0} atualizado(s), ${data.created ?? 0} novo(s)${data.linkedVariationsUpdated ? `, ${data.linkedVariationsUpdated} vínculo(s) atualizado(s)` : ""}${data.failed ? `, ${data.failed} com erro` : ""}.${failures ? ` ${failures}` : ""}`
      });
      router.refresh();
    } catch (e) {
      setMsg({ type: "err", text: e instanceof Error ? e.message : "Falha ao ler o arquivo." });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <a href="/api/products/sheet-export" className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium" style={{ borderColor: "var(--line)", color: "var(--ink)" }}>
        <Download size={15} /> {isOlist ? "Exportar CSV Olist" : "Exportar CSV"}
      </a>
      <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />} Atualizar pela planilha
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }}
      />
      <details className="text-xs" style={{ color: "var(--muted)" }}>
        <summary className="cursor-pointer underline underline-offset-2">Como atualizar pelo CSV</summary>
        {isOlist && <a className="mt-2 inline-block underline" href="/api/products/sheet-export?format=interno">Baixar CSV para edição</a>}
        <p className="max-w-3xl py-2 leading-relaxed">{isOlist ? "Baixe o CSV para edição e preserve" : "Exporte o CSV e preserve"} a coluna <strong>ID</strong>. Edite <strong>Código SKU</strong> para trocar o código
        ou <strong>SKU do pai</strong> para mudar o vínculo de uma variação. Renomear o principal atualiza suas variações;
        SKU do pai em branco mantém o vínculo. Preencha <strong>Custo</strong> para atualizar o custo de cada produto em lote;
        Custo em branco mantém o valor atual. A coluna <strong>Atributos no Bling</strong> aceita <strong>Cor:Branco;Tamanho:33</strong>;
        em branco, volta ao automático. Depois, envie em “Atualizar pela planilha”.
        </p>
      </details>
      {msg && (
        <span role={msg.type === "err" ? "alert" : "status"} className="w-full text-sm font-medium" style={{ color: msg.type === "err" ? "var(--danger)" : msg.type === "ok" ? "var(--ok)" : "var(--muted)" }}>
          {msg.text}
        </span>
      )}
    </div>
  );
}
