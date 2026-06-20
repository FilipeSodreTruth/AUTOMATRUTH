"use client";

import { useState } from "react";
import { Sparkles, Upload } from "lucide-react";
import { OwnImagesPanel } from "@/components/OwnImagesPanel";
import { ProductImagesPanel, type ProductImageItem } from "@/components/ProductImagesPanel";
import { ProductReferencePhotoPanel } from "@/components/ProductReferencePhotoPanel";

// Uma seção só para as imagens, com TOGGLE entre "Gerar com IA" e "Já tenho
// minhas fotos" — em vez de empilhar os dois painéis. Mostra só o modo ativo.
export function ProductImagesSection({
  productId,
  productName,
  showReference,
  referenceInitialUrl,
  hasGallery,
  galleryImages,
  ownInitial
}: {
  productId: string;
  productName: string;
  showReference: boolean;
  referenceInitialUrl: string | null;
  hasGallery: boolean;
  galleryImages: ProductImageItem[];
  ownInitial: string[];
}) {
  const [mode, setMode] = useState<"ia" | "own">(ownInitial.length > 0 ? "own" : "ia");

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
        <Toggle active={mode === "ia"} onClick={() => setMode("ia")} icon={<Sparkles size={15} />} label="Gerar com IA" />
        <Toggle active={mode === "own"} onClick={() => setMode("own")} icon={<Upload size={15} />} label="Já tenho minhas fotos" />
      </div>

      {mode === "ia" ? (
        <>
          {showReference && <ProductReferencePhotoPanel productId={productId} initialUrl={referenceInitialUrl} />}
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
