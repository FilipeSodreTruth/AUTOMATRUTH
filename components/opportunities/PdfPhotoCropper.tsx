"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Crop, Loader2 } from "lucide-react";
import { Button } from "@/components/ui";

type Point = { x: number; y: number };
type CropSelection = { x: number; y: number; width: number; height: number };
const RENDER_SCALE = 1.5;

export function normalizeCropSelection(start: Point, end: Point): CropSelection {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y)
  };
}

export function PdfPhotoCropper({
  studyId,
  itemId,
  sourcePage,
  initialPhotoUrl = null,
  onConfirmed
}: {
  studyId: string;
  itemId: string;
  sourcePage: number;
  initialPhotoUrl?: string | null;
  onConfirmed?: (photoUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragStartRef = useRef<Point | null>(null);
  const identity = JSON.stringify([studyId, itemId, sourcePage, initialPhotoUrl]);
  const identityRef = useRef(identity);
  const [selection, setSelection] = useState<CropSelection | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedPhoto, setConfirmedPhoto] = useState(initialPhotoUrl);
  const [previewRevision, setPreviewRevision] = useState(0);

  useEffect(() => {
    identityRef.current = identity;
    dragStartRef.current = null;
    setSelection(null);
    setSaving(false);
    setConfirmedPhoto(initialPhotoUrl);
    setPreviewRevision((revision) => revision + 1);
    setError(null);
  }, [identity, initialPhotoUrl]);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: { destroy: () => Promise<void> } | null = null;

    async function renderSourcePage() {
      setLoading(true);
      setError(null);
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url
        ).toString();
        const task = pdfjs.getDocument({
          url: `/api/opportunities/studies/${encodeURIComponent(studyId)}/source-pdf`
        });
        loadingTask = task;
        const document = await task.promise;
        const page = await document.getPage(sourcePage);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: RENDER_SCALE });
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) throw new Error("Canvas indisponivel.");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: context, viewport }).promise;
      } catch (renderError) {
        if (!cancelled) {
          console.error("Falha tecnica ao renderizar pagina do PDF.", renderError);
          setError("Nao foi possivel carregar a pagina do PDF.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void renderSourcePage();
    return () => {
      cancelled = true;
      void loadingTask?.destroy();
    };
  }, [sourcePage, studyId]);

  function canvasPoint(event: React.PointerEvent<HTMLCanvasElement>): Point {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) * canvas.width) / rect.width;
    const y = ((event.clientY - rect.top) * canvas.height) / rect.height;
    return {
      x: Math.max(0, Math.min(canvas.width, x)),
      y: Math.max(0, Math.min(canvas.height, y))
    };
  }

  function startDrag(event: React.PointerEvent<HTMLCanvasElement>) {
    if (loading || saving) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = canvasPoint(event);
    dragStartRef.current = point;
    setSelection({ x: point.x, y: point.y, width: 0, height: 0 });
  }

  function moveDrag(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!dragStartRef.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setSelection(normalizeCropSelection(dragStartRef.current, canvasPoint(event)));
  }

  function finishDrag(event: React.PointerEvent<HTMLCanvasElement>) {
    const start = dragStartRef.current;
    if (!start) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finalSelection = normalizeCropSelection(start, canvasPoint(event));
    dragStartRef.current = null;
    setSelection(finalSelection.width >= 2 && finalSelection.height >= 2 ? finalSelection : null);
  }

  async function confirmSelection() {
    const source = canvasRef.current;
    if (!source || !selection) return;
    const submittedIdentity = identity;
    setSaving(true);
    setError(null);
    try {
      const output = document.createElement("canvas");
      output.width = Math.max(1, Math.round(selection.width));
      output.height = Math.max(1, Math.round(selection.height));
      const context = output.getContext("2d");
      if (!context) throw new Error("Nao foi possivel preparar o recorte.");
      context.drawImage(
        source,
        selection.x,
        selection.y,
        selection.width,
        selection.height,
        0,
        0,
        output.width,
        output.height
      );
      const blob = await new Promise<Blob>((resolve, reject) => {
        output.toBlob((value) => value ? resolve(value) : reject(new Error("Falha ao gerar o PNG.")), "image/png");
      });

      const form = new FormData();
      form.append("confirm", "true");
      form.append("image", blob, `${itemId}.png`);
      form.append("page", String(sourcePage));
      form.append("x", String(selection.x));
      form.append("y", String(selection.y));
      form.append("width", String(selection.width));
      form.append("height", String(selection.height));
      form.append("pageWidth", String(source.width));
      form.append("pageHeight", String(source.height));
      form.append("renderScale", String(RENDER_SCALE));

      const response = await fetch(`/api/opportunities/items/${encodeURIComponent(itemId)}/photo`, {
        method: "POST",
        body: form
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) throw new Error(body.error || "Falha ao confirmar o recorte.");
      if (identityRef.current !== submittedIdentity) return;
      setConfirmedPhoto(body.photoUrl);
      setPreviewRevision((revision) => revision + 1);
      onConfirmed?.(body.photoUrl);
    } catch (saveError) {
      if (identityRef.current === submittedIdentity) {
        setError(saveError instanceof Error ? saveError.message : "Falha ao confirmar o recorte.");
      }
    } finally {
      if (identityRef.current === submittedIdentity) setSaving(false);
    }
  }

  const overlay = selection && canvasRef.current
    ? {
        left: `${(selection.x / canvasRef.current.width) * 100}%`,
        top: `${(selection.y / canvasRef.current.height) * 100}%`,
        width: `${(selection.width / canvasRef.current.width) * 100}%`,
        height: `${(selection.height / canvasRef.current.height) * 100}%`
      }
    : null;
  const previewUrl = confirmedPhoto
    ? `${confirmedPhoto}${confirmedPhoto.includes("?") ? "&" : "?"}rev=${previewRevision}`
    : null;

  return (
    <section
      className="rounded-card border p-4"
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      aria-label={`Pagina ${sourcePage} do catalogo`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--ink)" }}>
            <Crop size={16} aria-hidden="true" /> Pagina {sourcePage} do catalogo
          </h3>
          <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
            Arraste sobre a foto do produto e confirme o recorte.
          </p>
        </div>
        <Button
          type="button"
          onClick={confirmSelection}
          disabled={!selection || saving || loading}
        >
          {saving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
          Confirmar recorte
        </Button>
      </div>

      <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-control border" style={{ borderColor: "var(--line)" }}>
        <canvas
          ref={canvasRef}
          className="block h-auto max-w-full touch-none cursor-crosshair"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          aria-label={`Selecione o recorte na pagina ${sourcePage}`}
        />
        {loading && (
          <div className="absolute inset-0 flex min-h-48 items-center justify-center" style={{ background: "var(--panel-inset)" }}>
            <Loader2 size={22} className="animate-spin" style={{ color: "var(--muted)" }} aria-label="Carregando PDF" />
          </div>
        )}
        {overlay && (
          <div
            className="pointer-events-none absolute border-2"
            style={{ ...overlay, borderColor: "var(--accent)", background: "rgb(var(--accent-rgb) / .14)" }}
            aria-hidden="true"
          />
        )}
      </div>

      {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
      {previewUrl && (
        <div className="mt-3 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="Recorte confirmado"
            className="h-20 w-20 rounded-control border object-contain"
            style={{ borderColor: "var(--line)" }}
          />
          <p className="text-sm font-medium" style={{ color: "var(--ok)" }}>Recorte confirmado.</p>
        </div>
      )}
    </section>
  );
}
