"use client";

import { useState } from "react";
import { Sparkles, Upload } from "lucide-react";
import { OwnImagesPanel } from "@/components/OwnImagesPanel";
import { ProductImagesPanel, type ProductImageItem } from "@/components/ProductImagesPanel";
import { ProductReferencePhotoPanel } from "@/components/ProductReferencePhotoPanel";
import { ReferencePhotoPicker } from "@/components/ReferencePhotoPicker";

// Uma seção só para as imagens, com TOGGLE entre "Gerar com IA" e "Já tenho
// minhas fotos" — em vez de empilhar os dois painéis. Mostra só o modo ativo.
export function ProductImagesSection({
  productId,
  productName,
  showReference,
  referenceInitialUrl,
  referencePhotos,
  referenceSelected,
  hasGallery,
  galleryImages,
  ownInitial,
  useOwnInitial
}: {
  productId: string;
  productName: string;
  showReference: boolean;
  referenceInitialUrl: string | null;
  referencePhotos: string[];
  referenceSelected: string[];
  hasGallery: boolean;
  galleryImages: ProductImageItem[];
  ownInitial: string[];
  useOwnInitial: boolean;
}) {
  const [mode, setMode] = useState<"ia" | "own">(useOwnInitial || ownInitial.length > 0 ? "own" : "ia");

  // Salva o modo no produto, para o robo pular (ou voltar a gerar) na hora.
  function choose(next: "ia" | "own") {
    setMode(next);
    fetch(`/api/products/${productId}/image-mode`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ useOwnImages: next === "own" })
    }).catch(() => {});
  }

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
        <Toggle active={mode === "ia"} onClick={() => choose("ia")} icon={<Sparkles size={15} />} label="Gerar com IA" />
        <Toggle active={mode === "own"} onClick={() => choose("own")} icon={<Upload size={15} />} label="Já tenho minhas fotos" />
      </div>
      {mode === "own" && (
        <p className="-mt-1 text-xs text-emerald-600">Modo ativo: o robô não vai gerar imagens por IA para este produto.</p>
      )}

      {mode === "ia" ? (
        <>
          {showReference && <ProductReferencePhotoPanel productId={productId} initialUrl={referenceInitialUrl} />}
          {referencePhotos.length > 1 && (
            <ReferencePhotoPicker productId={productId} photos={referencePhotos} initialSelected={referenceSelected} />
          )}
          {hasGallery && <ProductImagesPanel productId={productId} productName={productName} images={galleryImages} />}
          {!showReference && !hasGallery && (
            <p className="text-sm text-slate-500">Vincule um anúncio ou defina a foto de referência para o robô gerar as imagens.</p>
          )}
        </>
      ) : (
        <OwnImagesPanel productId={productId} initial={ownInitial} embedded />
      )}
    </div>
  );
}

function Toggle({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
        active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
      }`}
    >
      {icon} {label}
    </button>
  );
}
