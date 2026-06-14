"use client";

import { useState } from "react";
import { ExternalLink, Images } from "lucide-react";
import { Button } from "@/components/ui";

const PHOTO_GPT_URL = "https://chatgpt.com/g/g-6a031b2806608191a3e358d89ece3835-truthmarketplace";

type ProductPhotoGptButtonProps = {
  productTitle: string;
  description: string;
  candidateId?: string;
  imageUrls: string[];
  marketplaceUrl?: string;
  disabledReason?: string;
};

export function ProductPhotoGptButton({ productTitle, description, candidateId, imageUrls, marketplaceUrl, disabledReason }: ProductPhotoGptButtonProps) {
  const [message, setMessage] = useState("");
  const canUse = !disabledReason && Boolean(candidateId) && imageUrls.length > 0 && description.trim().length > 0;

  async function openGpt() {
    if (!canUse) return;

    const prompt = buildPhotoPrompt({ productTitle, description, imageUrls, marketplaceUrl });
    window.open(PHOTO_GPT_URL, "_blank", "noopener,noreferrer");
    downloadCandidateImages(candidateId!, imageUrls.length);

    try {
      await navigator.clipboard.writeText(prompt);
      setMessage("Prompt copiado e fotos baixadas. Anexe as fotos no GPT aberto.");
    } catch {
      setMessage("GPT aberto e fotos baixadas. Copie o prompt manualmente se o navegador bloquear a area de transferencia.");
    }
  }

  return (
    <div className="inline-flex flex-col gap-1">
      <Button variant="secondary" onClick={openGpt} disabled={!canUse} title={!canUse ? disabledReason || "Produto sem descricao ou fotos vinculadas." : undefined}>
        <Images size={16} /> Abrir GPT e baixar fotos <ExternalLink size={14} />
      </Button>
      {message && <span className="text-xs font-medium text-emerald-700">{message}</span>}
      {!canUse && disabledReason && <span className="text-xs text-slate-500 dark:text-slate-400">{disabledReason}</span>}
    </div>
  );
}

function buildPhotoPrompt({
  productTitle,
  description,
  imageUrls,
  marketplaceUrl
}: {
  productTitle: string;
  description: string;
  imageUrls: string[];
  marketplaceUrl?: string;
}) {
  return [
    "Crie fotos de marketplace para o produto abaixo usando as informacoes e as imagens anexadas neste chat como referencia visual.",
    "",
    "Regras:",
    "Use somente as fotos anexadas como referencia visual do produto.",
    "Nao altere marca, modelo, cor, formato ou detalhes que aparecem nas fotos.",
    "Nao invente acessorios, embalagem, medidas, textos ou funcionalidades nao confirmadas.",
    "Priorize imagem limpa, realista, fundo branco ou ambiente neutro de e-commerce.",
    "Se houver duvida sobre algum detalhe, mantenha fiel ao produto das fotos.",
    "",
    `Titulo do produto: ${productTitle || "Nao informado"}`,
    "",
    "Descricao do produto:",
    description.trim() || "Nao informada",
    "",
    marketplaceUrl ? `Anuncio vinculado: ${marketplaceUrl}` : "",
    "",
    `Fotos de referencia: anexei ${imageUrls.length} foto(s) baixada(s) do anuncio vinculado. Analise as imagens anexadas, nao tente carregar links externos.`
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function downloadCandidateImages(candidateId: string, imageCount: number) {
  const total = Math.min(imageCount, 6);
  for (let index = 0; index < total; index += 1) {
    window.setTimeout(() => {
      const link = document.createElement("a");
      link.href = `/api/candidates/${candidateId}/images/${index}`;
      link.download = "";
      link.rel = "noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, index * 250);
  }
}
