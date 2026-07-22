"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button, Input } from "@/components/ui";

// Modal de confirmacao padrao do design system — substitui window.confirm/prompt.
// requireText: confirmacao digitada (ex.: nome do projeto) para acoes destrutivas.
export function ConfirmDialog({
  open, title, description, confirmLabel = "Confirmar", cancelLabel = "Cancelar",
  secondaryLabel, onSecondary,
  tone = "default", requireText, busy = false, onConfirm, onCancel
}: {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  // Segunda acao (opcional), ao lado do confirmar: ex. "Publicar mesmo assim".
  secondaryLabel?: string;
  onSecondary?: () => void;
  tone?: "default" | "danger";
  requireText?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState("");
  const boxRef = useRef<HTMLDivElement | null>(null);
  const prevFocus = useRef<HTMLElement | null>(null);
  useEffect(() => { if (open) setTyped(""); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel, busy]);
  // Focus trap: guarda o foco anterior, entra no dialog, Tab circula dentro,
  // e ao fechar devolve o foco ao elemento que abriu.
  useEffect(() => {
    if (!open) return;
    prevFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () =>
      Array.from(boxRef.current?.querySelectorAll<HTMLElement>("button, input, a[href], [tabindex]:not([tabindex='-1'])") ?? [])
        .filter((el) => !el.hasAttribute("disabled"));
    const alvo = boxRef.current?.querySelector<HTMLElement>("input") ?? focusables()[0];
    alvo?.focus();
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const els = focusables();
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onTab);
    return () => {
      window.removeEventListener("keydown", onTab);
      prevFocus.current?.focus();
    };
  }, [open]);

  if (!open) return null;
  const blocked = Boolean(requireText) && typed.trim() !== requireText?.trim();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "var(--overlay)" }} role="dialog" aria-modal="true" aria-label={title}>
      <div ref={boxRef} className="w-full max-w-md rounded-card border shadow-xl" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-base font-semibold" style={{ color: tone === "danger" ? "var(--danger)" : "var(--ink)" }}>{title}</h3>
          <button className="inline-flex h-8 w-8 items-center justify-center rounded-full border hover:bg-[color:var(--line)]" style={{ borderColor: "var(--line)", color: "var(--muted)" }} onClick={onCancel} disabled={busy} aria-label="Fechar">
            <X size={16} />
          </button>
        </div>
        <div className="px-5 py-4">
          {description && <div className="text-sm" style={{ color: "var(--ink)" }}>{description}</div>}
          {requireText && (
            <div className="mt-3">
              <p className="mb-1 text-xs" style={{ color: "var(--muted)" }}>
                Digite <strong style={{ color: "var(--ink)" }}>{requireText}</strong> para confirmar:
              </p>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
            </div>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
            {secondaryLabel && onSecondary && (
              <Button variant="secondary" onClick={onSecondary} disabled={busy || blocked}>
                {secondaryLabel}
              </Button>
            )}
            <Button variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm} disabled={busy || blocked}>
              {busy ? "Aguarde..." : confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
