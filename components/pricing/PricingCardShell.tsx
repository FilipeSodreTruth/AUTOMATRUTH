"use client";

import { ClientPriceRequest } from "./ClientPriceRequest";
import type { CardPriceRequest } from "@/lib/pricing-cards";
import { ImageOff } from "lucide-react";
import type { MouseEvent, ReactNode, Ref } from "react";

export function PricingCardGrid({ children }: { children: ReactNode }) {
  return <div className="mt-4 grid gap-3">{children}</div>;
}

export function PricingCardShell({
  ref, priceRequest,
  checked,
  onCheckboxClick,
  onToggle,
  checkboxLabel,
  thumbnail,
  title,
  subtitle,
  focused = false,
  children
}: {
  ref?: Ref<HTMLDivElement>;
  priceRequest?: CardPriceRequest;
  checked: boolean;
  onCheckboxClick: (event: MouseEvent) => void;
  onToggle: () => void;
  checkboxLabel: string;
  thumbnail: string | null;
  title: string;
  subtitle: ReactNode;
  // Card de um handoff (ex.: "finalista" validado noutra tela) - realce
  // visual + aria-current, mesmo efeito que a linha focada tinha no
  // ManualPriceGrid antigo (components/ManualPriceGrid.tsx).
  focused?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      aria-current={focused ? "true" : undefined}
      className="flex gap-3 rounded-card border p-3"
      style={{
        borderColor: "var(--line)",
        background: focused
          ? "color-mix(in srgb, var(--neon) 10%, transparent)"
          : "var(--panel)"
      }}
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
        {priceRequest && <ClientPriceRequest request={priceRequest} productId={priceRequest.productId}/>}
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}
