"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui";
import { TextEditModal, type TextEditModalProduct } from "@/components/products/TextEditModal";

type Props = {
  productId: string;
  productName: string;
  onClose: () => void;
  onStatusChange: (productId: string, status: string) => void;
};

export function TextEditModalLoader({ productId, productName, onClose, onStatusChange }: Props) {
  const [product, setProduct] = useState<TextEditModalProduct | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setProduct(null);
    setError("");
    async function load() {
      try {
        const response = await fetch(`/api/products/${encodeURIComponent(productId)}/text-editor`, {
          signal: controller.signal, cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok || !data.ok || data.product?.id !== productId) {
          throw new Error(data.error || "Falha ao carregar o texto.");
        }
        if (!controller.signal.aborted) setProduct(data.product);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Falha ao carregar o texto.");
      }
    }
    void load();
    return () => controller.abort();
  }, [productId, attempt]);

  if (product) return <TextEditModal key={product.id} product={product} onClose={onClose} onStatusChange={onStatusChange} />;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "var(--overlay)" }} role="dialog" aria-modal="true" aria-label={productName}>
      <div className="w-full max-w-lg rounded-card border p-5 shadow-xl" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="font-semibold" style={{ color: "var(--ink)" }}>{productName}</h3>
          <button onClick={onClose} aria-label="Fechar modal" className="focus-ring rounded-full p-2"><X size={18} /></button>
        </div>
        {error ? (
          <>
            <p role="alert" className="mb-4 text-sm" style={{ color: "var(--danger)" }}>{error}</p>
            <Button onClick={() => setAttempt(value => value + 1)}>Tentar novamente</Button>
          </>
        ) : (
          <p role="status" className="flex items-center gap-2 text-sm" style={{ color: "var(--muted)" }}>
            <Loader2 size={16} className="animate-spin" /> Carregando texto...
          </p>
        )}
      </div>
    </div>
  );
}
