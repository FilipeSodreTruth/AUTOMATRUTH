"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link as LinkIcon, Save, Search } from "lucide-react";
import { Button, Card, Input, Textarea } from "@/components/ui";

export function ManualMlLinkPanel({ productId, initialDescription = "", initialLink = "" }: { productId: string; initialDescription?: string; initialLink?: string }) {
  const router = useRouter();
  const [link, setLink] = useState(initialLink);
  const [loading, setLoading] = useState(false);
  const [savingDescription, setSavingDescription] = useState(false);
  const [description, setDescription] = useState(initialDescription);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit() {
    setLoading(true);
    setMessage("");
    setError("");
    const response = await fetch(`/api/products/${productId}/manual-ml-link`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ link })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      setError(data.error || "Nao foi possivel buscar esse link.");
      setLoading(false);
      return;
    }
    setMessage(`Busca concluida: ${data.candidates || 0} candidato(s) encontrados. Atualizando tela...`);
    setLoading(false);
    router.refresh();
  }

  async function saveDescription() {
    if (description.trim().length < 40) {
      setMessage("");
      setError("Cole a descricao, ficha tecnica ou texto comercial da pagina antes de salvar a fonte externa.");
      return;
    }

    setSavingDescription(true);
    setMessage("");
    setError("");
    const response = await fetch(`/api/products/${productId}/manual-ml-description`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ link, description })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      setError(data.error || "Nao foi possivel salvar a descricao.");
      setSavingDescription(false);
      return;
    }
    setMessage(`Texto manual salvo (${data.chars} caracteres). Agora e so gerar a descricao.`);
    setSavingDescription(false);
    router.refresh();
  }

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-start gap-3">
        <div className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700">
          <LinkIcon size={18} />
        </div>
        <div>
          <h2 className="text-base font-semibold">Buscar fontes do produto</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Use a busca do Mercado Livre para candidatos. Se a API bloquear, cole o texto do anuncio manualmente abaixo.</p>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Link do Mercado Livre" />
        <Button onClick={submit} disabled={loading || !link.trim()}>
          <Search size={16} /> {loading ? "Buscando..." : "Buscar"}
        </Button>
      </div>
      <div className="mt-5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4">
        <div className="mb-4 flex items-start gap-3">
          <div className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700">
            <LinkIcon size={18} />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Texto manual para a IA</p>
            <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">
              Cole a descricao visivel do anuncio, ficha tecnica ou caracteristicas. O texto salvo entra na IA como contexto, sem substituir a planilha.
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <label className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300" htmlFor="external-source-description">
            Texto encontrado na pagina
          </label>
          <Button className="h-9" variant="secondary" onClick={saveDescription} disabled={savingDescription}>
            <Save size={15} /> {savingDescription ? "Salvando..." : "Salvar texto manual"}
          </Button>
        </div>
        <Textarea
          id="external-source-description"
          className="mt-2 min-h-56 w-full resize-y bg-white dark:bg-slate-900 text-sm leading-6"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Cole aqui a descricao, ficha tecnica, caracteristicas ou texto comercial encontrado no site..."
        />
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">O link identifica a origem. O texto abaixo e o que realmente sera usado pela IA.</p>
      </div>
      {message && <p className="mt-3 text-sm font-medium text-emerald-700">{message}</p>}
      {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p>}
    </Card>
  );
}
