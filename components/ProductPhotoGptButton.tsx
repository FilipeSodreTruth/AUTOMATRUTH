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
  // Fallback: fotos PROPRIAS ("Ja tenho minhas fotos") quando nao ha anuncio
  // vinculado. Funciona com >=1 foto propria. Tem prioridade menor que o anuncio.
  ownImageProductId?: string;
  ownImageUrls?: string[];
};

export function ProductPhotoGptButton({
  productTitle,
  description,
  candidateId,
  imageUrls,
  marketplaceUrl,
  disabledReason,
  ownImageProductId,
  ownImageUrls
}: ProductPhotoGptButtonProps) {
  const [message, setMessage] = useState("");

  // Prioriza as fotos do anuncio vinculado; sem elas, usa as fotos proprias.
  const candidatePhotos = candidateId ? imageUrls : [];
  const usingCandidate = candidatePhotos.length > 0;
  const ownPhotos = ownImageProductId ? ownImageUrls ?? [] : [];
  const photos = usingCandidate ? candidatePhotos : ownPhotos;
  const canUse = !disabledReason && photos.length > 0 && description.trim().length > 0;

  async function openGpt() {
    if (!canUse) return;

    const prompt = buildPhotoPrompt({ productTitle, description, photoCount: photos.length, marketplaceUrl: usingCandidate ? marketplaceUrl : undefined });
    window.open(PHOTO_GPT_URL, "_blank", "noopener,noreferrer");
    downloadPhotos(usingCandidate ? `/api/candidates/${candidateId}/images` : `/api/products/${ownImageProductId}/own-images`, photos.length);

    try {
      await navigator.clipboard.writeText(prompt);
      setMessage("Prompt copiado e fotos baixadas. Anexe as fotos no GPT aberto.");
    } catch {
      setMessage("GPT aberto e fotos baixadas. Copie o prompt manualmente se o navegador bloquear a área de transferência.");
    }
  }

  return (
    <div className="inline-flex flex-col gap-1">
      <Button variant="secondary" onClick={openGpt} disabled={!canUse} title={!canUse ? disabledReason || "Produto sem descrição ou fotos." : undefined}>
        <Images size={16} /> Abrir GPT e baixar fotos <ExternalLink size={14} />
      </Button>
      {message && <span className="text-xs font-medium" style={{ color: "var(--ok)" }}>{message}</span>}
      {!canUse && disabledReason && <span className="text-xs" style={{ color: "var(--muted)" }}>{disabledReason}</span>}
    </div>
  );
}

function buildPhotoPrompt({
  productTitle,
  description,
  photoCount,
  marketplaceUrl
}: {
  productTitle: string;
  description: string;
  photoCount: number;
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
    `Fotos de referencia: anexei ${photoCount} foto(s) do produto. Analise as imagens anexadas, nao tente carregar links externos.`
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function downloadPhotos(baseUrl: string, count: number) {
  const total = Math.min(count, 6);
  for (let index = 0; index < total; index += 1) {
    window.setTimeout(() => {
      const link = document.createElement("a");
      link.href = `${baseUrl}/${index}`;
      link.download = "";
      link.rel = "noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, index * 250);
  }
}
