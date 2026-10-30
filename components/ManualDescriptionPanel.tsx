"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Link as LinkIcon, Loader2, Save, Wand2 } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Textarea } from "@/components/ui";

// Texto manual: referência para gerar copy ou descrição final com só título por IA.
export function ManualDescriptionPanel({
  productId,
  sheetDescription = "",
  initialDescription = "",
  initialLink = ""
}: {
  productId: string;
  sheetDescription?: string;
  initialDescription?: string;
  initialLink?: string;
}) {
  const router = useRouter();
  const [description, setDescription] = useState(initialDescription);
  const [descSource, setDescSource] = useState<"manual" | "sheet">("manual");
  const [saving, setSaving] = useState<"reference" | "final" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function saveDescription(mode: "reference" | "final") {
    if (description.trim().length < 40) {
      setMessage("");
      setError("Cole uma descrição com mais detalhes antes de salvar (mínimo de 40 caracteres).");
      return;
    }
    setSaving(mode);
    setMessage("");
    setError("");
    let referenceSaved = false;
    try {
      const response = await fetch(`/api/products/${productId}/${mode === "final" ? "final-description" : "manual-ml-description"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mode === "final" ? { description } : { link: initialLink, description })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Não foi possível salvar a descrição.");
      if (mode === "reference") {
        referenceSaved = true;
        const generated = await fetch(`/api/products/${productId}/generate-ai`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({})
        });
        const result = await generated.json().catch(() => ({}));
        if (!generated.ok || !result.ok) throw new Error(result.error || "Não foi possível gerar o texto.");
      }
      setMessage(mode === "final" ? "Descrição salva sem alterações e título gerado. Confira em Ver/editar texto." : "Título e descrição gerados usando o texto como referência. Confira em Ver/editar texto.");
      router.refresh();
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Não foi possível concluir a operação.";
      setError(referenceSaved ? `A referência foi salva, mas a geração falhou. ${detail}` : detail);
      if (referenceSaved) router.refresh();
    } finally {
      setSaving(null);
    }
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-4 flex items-start gap-3">
        <div
          className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
          style={{ background: "color-mix(in srgb, var(--info) 14%, transparent)", color: "var(--info)" }}
        >
          <LinkIcon size={18} />
        </div>
        <div>
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Descrição manual</h2>
          <p className="mt-1 text-sm leading-6" style={{ color: "var(--muted)" }}>
            Cole a descrição, ficha técnica ou características. Use como referência para a IA escrever o anúncio ou como descrição final, gerando apenas o título.
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }} htmlFor="external-source-description">
            Fonte do texto
          </label>
          {sheetDescription.trim() && (
            <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
              <button
                type="button"
                disabled={Boolean(saving)}
                onClick={() => setDescSource("manual")}
                className="rounded-full px-2.5 py-1 text-xs font-medium"
                style={descSource === "manual" ? { background: "var(--panel)", color: "var(--ink)" } : { color: "var(--muted)" }}
              >
                Texto manual
              </button>
              <button
                type="button"
                disabled={Boolean(saving)}
                onClick={() => {
                  setDescSource("sheet");
                  setDescription(sheetDescription.trim());
                  setError("");
                }}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium"
                style={descSource === "sheet" ? { background: "var(--panel)", color: "var(--ink)" } : { color: "var(--muted)" }}
                title="Usa a descrição que veio da planilha"
              >
                <FileText size={13} /> Da planilha
              </button>
            </div>
          )}
        </div>
      </div>
      <Textarea
        id="external-source-description"
        className="mt-2 min-h-56 w-full resize-y text-sm leading-6"
        value={description}
        disabled={Boolean(saving)}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="Cole aqui a descrição, ficha técnica, características ou texto comercial encontrado no site..."
      />
      <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Ao usar como descrição final, o conteúdo e as quebras de linha são preservados. A IA gera somente o título.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => saveDescription("reference")} disabled={Boolean(saving)}>
          {saving === "reference" ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
          {saving === "reference" ? "Salvando e gerando..." : "Salvar e gerar descrição"}
        </Button>
        <Button onClick={() => saveDescription("final")} disabled={Boolean(saving)}>
          {saving === "final" ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
          {saving === "final" ? "Salvando e gerando título..." : "Usar esta descrição e gerar título"}
        </Button>
      </div>
      {message && <p role="status" className="mt-3 text-sm font-medium" style={{ color: "var(--ok)" }}>{message}</p>}
      {error && <p role="alert" className="mt-3 rounded-card px-3 py-2 text-sm font-medium" style={{ background: "color-mix(in srgb, var(--danger) 12%, transparent)", color: "var(--danger)" }}>{error}</p>}
    </Panel>
  );
}
