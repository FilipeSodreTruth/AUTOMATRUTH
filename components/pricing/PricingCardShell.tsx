"use client";

import { ImageOff } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

export function PricingCardGrid({ children }: { children: ReactNode }) {
  return <div className="mt-4 grid gap-3">{children}</div>;
}

export function PricingCardShell({
  checked,
  onCheckboxClick,
  onToggle,
  checkboxLabel,
  thumbnail,
  title,
  subtitle,
  children
}: {
  checked: boolean;
  onCheckboxClick: (event: MouseEvent) => void;
  onToggle: () => void;
  checkboxLabel: string;
  thumbnail: string | null;
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="flex gap-3 rounded-card border p-3"
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
    >
      <input
        type="checkbox"
        aria-label={checkboxLabel}
        checked={checked}
        onClick={onCheckboxClick}
        onChange={onToggle}
        className="mt-1 shrink-0"
      />
      <div
        className="h-12 w-12 shrink-0 overflow-hidden rounded-md"
        style={{ background: "var(--line)" }}
      >
        {thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbnail} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <ImageOff size={18} style={{ color: "var(--muted)" }} />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium" style={{ color: "var(--ink)" }}>{title}</p>
        <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>{subtitle}</p>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}
