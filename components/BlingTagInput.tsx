"use client";

import { useEffect, useRef, useState } from "react";
import { Tag } from "lucide-react";
import { Input } from "@/components/ui";

// Define a tag/grupo usada na exportacao pro Bling (CSV: coluna "Grupo de
// Tags/Tags" = "Grupo: <tag>"). Vazio = padrao "Truth Commerce". Salva no projeto
// (debounce); vale para o "Baixar Bling" (CSV) e fica disponivel pro export.
export function BlingTagInput({ projectId, initialTag }: { projectId: string; initialTag: string }) {
  const [tag, setTag] = useState(initialTag);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function onChange(value: string) {
    setTag(value);
    setStatus("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/projects/${projectId}/bling-tag`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ tag: value })
        });
        setStatus(res.ok ? "saved" : "error");
      } catch {
        setStatus("error");
      }
    }, 600);
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium" style={{ color: "var(--muted)" }}>
          <Tag size={13} /> Tag do Bling
        </span>
        <Input
          value={tag}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Truth Commerce"
          className="h-10 w-48"
          title='Grupo de tags exportado pro Bling. Vazio = "Truth Commerce".'
        />
      </div>
      <span className="text-[11px] leading-3" style={{ color: "var(--warn)" }}>So vale na exportacao por planilha (CSV). O envio direto pro Bling (API) nao leva a tag.</span>
      <span className="h-3 text-[11px] leading-3">
        {status === "saving" && <span style={{ color: "var(--muted)" }}>salvando…</span>}
        {status === "saved" && <span style={{ color: "var(--ok)" }}>salvo</span>}
        {status === "error" && <span style={{ color: "var(--danger)" }}>erro ao salvar</span>}
        {status === "idle" && !tag && <span style={{ color: "var(--muted)" }}>padrao: Truth Commerce</span>}
      </span>
    </div>
  );
}
