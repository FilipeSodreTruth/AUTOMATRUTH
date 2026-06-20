"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Chrome, Download, FileText, Link as LinkIcon, Save, Search } from "lucide-react";
import { Button, Card, Input, Textarea } from "@/components/ui";

export function ManualMlLinkPanel({
  productId,
  productName = "",
  captureUrl = "",
  sheetDescription = "",
  initialDescription = "",
  initialLink = ""
}: {
  productId: string;
  productName?: string;
  captureUrl?: string;
  sheetDescription?: string;
  initialDescription?: string;
  initialLink?: string;
}) {
  const router = useRouter();
  const [link, setLink] = useState(initialLink);
  const [loading, setLoading] = useState(false);
  const [savingDescription, setSavingDescription] = useState(false);
  const [description, setDescription] = useState(initialDescription);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [capturing, setCapturing] = useState(false);
  const [descSource, setDescSource] = useState<"manual" | "sheet">("manual");
  // null = ainda verificando; a extensao marca data-truth-capture em toda pagina.
  const [extInstalled, setExtInstalled] = useState<boolean | null>(null);

  useEffect(() => {
    let tries = 0;
    let alive = true;
    const check = () => {
      if (!alive) return;
      if (document.documentElement.getAttribute("data-truth-capture")) {
        setExtInstalled(true);
        return;
      }
      tries += 1;
      if (tries >= 6) {
        setExtInstalled(false);
        return;
      }
      setTimeout(check, 400);
    };
    check();
    return () => {
      alive = false;
    };
  }, []);

  // Captura universal: arma a extensao para selecionar a secao de QUALQUER site
  // como fonte deste produto (para itens sem anuncio no Mercado Livre). Abre uma
  // busca do Google com o alvo no hash; a extensao mostra o seletor em todo site.
  async function startCapture() {
    if (extInstalled === false) {
      setError("Extensao Truth Capture nao detectada. Baixe e instale abaixo antes de capturar.");
      return;
    }
    setCapturing(true);
    setMessage("");
    setError("");
    try {
      const tokenResponse = await fetch("/api/auth/extension-token");
      const tokenData = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !tokenData.token) {
        throw new Error("Falha ao gerar o token da extensao. Recarregue a pagina.");
      }
      const target = {
        mode: "capture",
        id: productId,
        name: productName,
        callbackUrl: `${window.location.origin}/api/curation/browser-source?token=${encodeURIComponent(tokenData.token)}`
      };
      // Abre direto o link da planilha (ou o link digitado). Sem link, cai numa
      // busca do Google pelo nome do produto.
      const direct = (link.trim() || captureUrl.trim());
      const base = /^https?:\/\//i.test(direct)
        ? direct
        : `https://www.google.com/search?q=${encodeURIComponent(productName || "")}`;
      const url = `${base}#tmCaptureInit=${encodeURIComponent(JSON.stringify(target))}`;
      window.open(url, "_blank", "noopener,noreferrer");
      setMessage(
        /^https?:\/\//i.test(direct)
          ? "Aba aberta no link do produto. Na extensao Truth Capture, clique em \"Selecionar secao\" e clique no bloco com a descricao."
          : "Sem link: abri uma busca no Google pelo nome. Va ate a pagina do produto e clique em \"Selecionar secao\"."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao iniciar a captura.");
    } finally {
      setCapturing(false);
    }
  }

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
          <p className="mt-1 text-sm text-slate-600">Use a busca do Mercado Livre para candidatos. Se a API bloquear, cole o texto do anuncio manualmente abaixo.</p>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Link do Mercado Livre" />
        <Button onClick={submit} disabled={loading || !link.trim()}>
          <Search size={16} /> {loading ? "Buscando..." : "Buscar"}
        </Button>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button type="button" variant="secondary" onClick={startCapture} disabled={capturing}>
          <Chrome size={15} /> {capturing ? "Abrindo..." : "Capturar de um site (extensao)"}
        </Button>
        <p className="text-xs text-slate-500">
          Abre o link do produto (planilha ou campo acima) em outra aba; na extensao, clique no bloco com a descricao e ela salva como fonte. Sem link, abre uma busca pelo nome.
        </p>
      </div>
      {extInstalled === false && (
        <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
          <p className="text-xs font-medium text-amber-900">Extensao Truth Capture nao detectada neste navegador.</p>
          <div className="mt-1.5 flex items-center gap-2">
            <a
              href="/api/extension/download"
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <Download size={14} /> Baixar extensao (.zip)
            </a>
            <span className="text-xs text-amber-800">
              Descompacte, abra <code>chrome://extensions</code>, ative o Modo do desenvolvedor e clique em &quot;Carregar sem compactacao&quot;.
            </span>
          </div>
        </div>
      )}
      <div className="mt-5 rounded-md border border-slate-200 bg-slate-50 p-4">
        <div className="mb-4 flex items-start gap-3">
          <div className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700">
            <LinkIcon size={18} />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">Texto manual para a IA</p>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Cole a descricao visivel do anuncio, ficha tecnica ou caracteristicas. O texto salvo entra na IA como contexto, sem substituir a planilha.
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-600" htmlFor="external-source-description">
              Fonte do texto
            </label>
            {sheetDescription.trim() && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setDescSource("manual")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${descSource === "manual" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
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
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${descSource === "sheet" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}
                  title="Usa a descricao que veio da planilha"
                >
                  <FileText size={13} /> Da planilha
                </button>
              </div>
            )}
          </div>
          <Button className="h-9 shrink-0" variant="secondary" onClick={saveDescription} disabled={savingDescription}>
            <Save size={15} /> {savingDescription ? "Salvando..." : "Salvar texto manual"}
          </Button>
        </div>
        <Textarea
          id="external-source-description"
          className="mt-2 min-h-56 w-full resize-y bg-white text-sm leading-6"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Cole aqui a descricao, ficha tecnica, caracteristicas ou texto comercial encontrado no site..."
        />
        <p className="mt-2 text-xs text-slate-500">O link identifica a origem. O texto abaixo e o que realmente sera usado pela IA.</p>
      </div>
      {message && <p className="mt-3 text-sm font-medium text-emerald-700">{message}</p>}
      {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p>}
    </Card>
  );
}
