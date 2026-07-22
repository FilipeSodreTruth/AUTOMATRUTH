"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Link as LinkIcon, Save } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Textarea } from "@/components/ui";

// "Texto manual para a IA": fonte de texto que a IA usa como contexto da descricao
// (sem substituir a planilha). Fica na aba DESCRICAO. Separado do painel de buscar
// fontes/anuncio (ManualMlLinkPanel), que fica na aba Anuncio.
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
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function saveDescription() {
    if (description.trim().length < 40) {
      setMessage("");
      setError("Cole a descrição, ficha técnica ou texto comercial da página antes de salvar a fonte externa.");
      return;
    }
    setSaving(true);
    setMessage("");
    setError("");
    const response = await fetch(`/api/products/${productId}/manual-ml-description`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ link: initialLink, description })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      setError(data.error || "Não foi possível salvar a descrição.");
      setSaving(false);
      return;
    }
    setMessage(`Texto manual salvo (${data.chars} caracteres). Agora é só gerar a descrição.`);
    setSaving(false);
    router.refresh();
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
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Texto manual para a IA</h2>
          <p className="mt-1 text-sm leading-6" style={{ color: "var(--muted)" }}>
            Cole a descrição visível do anúncio, ficha técnica ou características. O texto salvo entra na IA como contexto, sem substituir a planilha.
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
                onClick={() => setDescSource("manual")}
                className="rounded-full px-2.5 py-1 text-xs font-medium"
                style={descSource === "manual" ? { background: "var(--panel)", color: "var(--ink)" } : { color: "var(--muted)" }}
              >
                Texto manual
              </button>
              <button
                type="button"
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
        <Button className="h-9 shrink-0" variant="secondary" onClick={saveDescription} disabled={saving}>
          <Save size={15} /> {saving ? "Salvando..." : "Salvar texto manual"}
        </Button>
      </div>
      <Textarea
        id="external-source-description"
        className="mt-2 min-h-56 w-full resize-y text-sm leading-6"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="Cole aqui a descrição, ficha técnica, características ou texto comercial encontrado no site..."
      />
      <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>O texto acima é o que realmente será usado pela IA como fonte/contexto.</p>
      {message && <p className="mt-3 text-sm font-medium" style={{ color: "var(--ok)" }}>{message}</p>}
      {error && <p className="mt-3 rounded-card px-3 py-2 text-sm font-medium" style={{ background: "color-mix(in srgb, var(--danger) 12%, transparent)", color: "var(--danger)" }}>{error}</p>}
    </Panel>
  );
}
