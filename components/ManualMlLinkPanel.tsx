"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Chrome, Download, Link as LinkIcon, Search } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

// "Buscar fontes do produto": busca candidatos no ML por link e captura de um site
// pela extensao. Fica na aba ANUNCIO. O "Texto manual para a IA" foi separado em
// ManualDescriptionPanel (aba Descricao).
export function ManualMlLinkPanel({
  productId,
  productName = "",
  captureUrl = "",
  initialLink = ""
}: {
  productId: string;
  productName?: string;
  captureUrl?: string;
  initialLink?: string;
}) {
  const router = useRouter();
  const [link, setLink] = useState(initialLink);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [capturing, setCapturing] = useState(false);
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
      setError("Extensão Truth Capture não detectada. Baixe e instale abaixo antes de capturar.");
      return;
    }
    setCapturing(true);
    setMessage("");
    setError("");
    try {
      const tokenResponse = await fetch("/api/auth/extension-token");
      const tokenData = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !tokenData.token) {
        throw new Error("Falha ao gerar o token da extensão. Recarregue a página.");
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
          ? "Aba aberta no link do produto. Na extensão Truth Capture, clique em \"Selecionar secao\" e clique no bloco com a descrição."
          : "Sem link: abri uma busca no Google pelo nome. Vá até a página do produto e clique em \"Selecionar secao\"."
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
      setError(data.error || "Não foi possível buscar esse link.");
      setLoading(false);
      return;
    }
    setMessage(`Busca concluída: ${data.candidates || 0} candidato(s) encontrados. Atualizando tela...`);
    setLoading(false);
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
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Buscar fontes do produto</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Capture o anúncio da Shopee (ou outro site) pela extensão, ou use a busca do Mercado Livre para candidatos.</p>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button type="button" onClick={startCapture} disabled={capturing}>
          <Chrome size={15} /> {capturing ? "Abrindo..." : "Capturar da Shopee (ou outro site)"}
        </Button>
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          Abre o link do produto (planilha ou campo abaixo) em outra aba; na extensão, clique no bloco com a descrição e ela salva como fonte. Sem link, abre uma busca pelo nome.
        </p>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="h-px flex-1" style={{ background: "var(--line)" }} />
        <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>ou pelo Mercado Livre</span>
        <div className="h-px flex-1" style={{ background: "var(--line)" }} />
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Link do Mercado Livre" />
        <Button variant="secondary" onClick={submit} disabled={loading || !link.trim()}>
          <Search size={16} /> {loading ? "Buscando..." : "Buscar"}
        </Button>
      </div>
      {extInstalled === false && (
        <div className="mt-2 rounded-card border p-3" style={{ borderColor: "color-mix(in srgb, var(--warn) 35%, transparent)", background: "color-mix(in srgb, var(--warn) 10%, transparent)" }}>
          <p className="text-xs font-medium" style={{ color: "var(--warn)" }}>Extensão Truth Capture não detectada neste navegador.</p>
          <div className="mt-1.5 flex items-center gap-2">
            <a
              href="/api/extension/download"
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-semibold"
              style={{ borderColor: "color-mix(in srgb, var(--warn) 45%, transparent)", background: "color-mix(in srgb, var(--warn) 16%, transparent)", color: "var(--warn)" }}
            >
              <Download size={14} /> Baixar extensão (.zip)
            </a>
            <span className="text-xs" style={{ color: "var(--warn)" }}>
              Descompacte, abra <code>chrome://extensions</code>, ative o Modo do desenvolvedor e clique em &quot;Carregar sem compactação&quot;.
            </span>
          </div>
        </div>
      )}
      {message && <p className="mt-3 text-sm font-medium" style={{ color: "var(--ok)" }}>{message}</p>}
      {error && <p className="mt-3 rounded-card px-3 py-2 text-sm font-medium" style={{ background: "color-mix(in srgb, var(--danger) 12%, transparent)", color: "var(--danger)" }}>{error}</p>}
    </Panel>
  );
}
