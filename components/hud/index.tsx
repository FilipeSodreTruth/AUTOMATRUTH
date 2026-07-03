"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { scoreTone, sparklinePoints, type Tone } from "@/lib/hud";

// Kicker: rotulo "◢ TEXTO" em mono verde.
export function Kicker({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("font-mono text-[10px] font-bold tracking-[.2em]", className)} style={{ color: "var(--green-text)" }}>
      ◢ {children}
    </p>
  );
}

// GridBackdrop: fundo grid blueprint (absoluto, sutil). So em vitrines.
export function GridBackdrop({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-0 opacity-50", className)}
      style={{
        backgroundImage:
          "linear-gradient(var(--line) 1px,transparent 1px),linear-gradient(90deg,var(--line) 1px,transparent 1px)",
        backgroundSize: "26px 26px"
      }}
    />
  );
}

// Panel: cartao base HUD. variant "flat" (bancada) | "showcase" (vitrine, com faixa).
export function Panel({
  className, variant = "flat", style, ...props
}: React.HTMLAttributes<HTMLDivElement> & { variant?: "flat" | "showcase" }) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-[14px] border",
        variant === "showcase" && "before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-[var(--neon)]",
        className
      )}
      style={{ borderColor: "var(--line)", background: "var(--panel)", ...style }}
      {...props}
    />
  );
}

// CountUp: numero que sobe. Respeita reduced-motion (mostra o valor final direto).
export function CountUp({ value, duration = 900, className }: { value: number; duration?: number; className?: string }) {
  const [display, setDisplay] = useState(0);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setDisplay(value); return; }
    const start = performance.now();
    const from = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setDisplay(Math.round(from + (value - from) * p));
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); };
  }, [value, duration]);
  return <span className={className}>{display.toLocaleString("pt-BR")}</span>;
}

// Sparkline: mini grafico a partir de number[].
export function Sparkline({ values, className, w = 100, h = 24 }: { values: number[]; className?: string; w?: number; h?: number }) {
  const points = sparklinePoints(values, w, h);
  if (!points) return null;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={className} aria-hidden>
      <polyline points={points} fill="none" stroke="var(--neon)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// StatTile: numero gigante + label + sparkline opcional. accent -> verde.
export function StatTile({
  label, value, accent = false, spark, showcase = false, className
}: { label: string; value: React.ReactNode; accent?: boolean; spark?: number[]; showcase?: boolean; className?: string }) {
  return (
    <Panel variant={showcase ? "showcase" : "flat"} className={cn("p-4", showcase && "hud-rise", className)}>
      <p className="font-mono text-[9px] uppercase tracking-[.14em]" style={{ color: "var(--muted)" }}>{label}</p>
      <div
        className="mt-1.5 font-mono text-[28px] font-extrabold leading-none"
        style={{ color: accent ? "var(--green-text)" : "var(--ink)", textShadow: showcase ? "var(--glow)" : "none" }}
      >
        {value}
      </div>
      {spark && spark.length > 0 && <div className="mt-2"><Sparkline values={spark} /></div>}
    </Panel>
  );
}

// LaneBar: barra de fila que preenche (e brilha no dark).
export function LaneBar({ label, pct, animate = false }: { label: string; pct: number; animate?: boolean }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="w-14 shrink-0 text-[10px]" style={{ color: "var(--muted)" }}>{label}</span>
      <div className="h-[7px] flex-1 overflow-hidden rounded-[4px]" style={{ background: "var(--line)" }}>
        <div
          className={cn("h-full rounded-[4px]", animate && "hud-fill")}
          style={{ width: `${clamped}%`, background: "var(--neon)", boxShadow: "var(--glow)" }}
        />
      </div>
      <span className="w-8 text-right font-mono text-[10px] font-bold" style={{ color: "var(--ink)" }}>{clamped}%</span>
    </div>
  );
}

const TONE_VAR: Record<Tone, string> = {
  ok: "var(--ok)",
  warn: "var(--warn)",
  info: "var(--info)",
  danger: "var(--danger)",
  muted: "var(--muted)"
};

// Chip: status pill (texto + cor, nao so cor). Cores derivadas do token via color-mix p/ seguir o tema.
export function Chip({ tone = "muted", children }: { tone?: Tone; children: React.ReactNode }) {
  const v = TONE_VAR[tone];
  const isMuted = tone === "muted";
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-bold tracking-[.04em]"
      style={{
        color: v,
        background: isMuted ? "transparent" : `color-mix(in srgb, ${v} 12%, transparent)`,
        border: `1px solid ${isMuted ? "var(--line)" : `color-mix(in srgb, ${v} 28%, transparent)`}`
      }}
    >
      {children}
    </span>
  );
}

// Score: numero mono colorido por faixa.
export function Score({ value, highMin, mediumMin }: { value: number; highMin?: number; mediumMin?: number }) {
  const tone = scoreTone(value, highMin, mediumMin);
  const color = tone === "ok" ? "var(--ok)" : tone === "warn" ? "var(--warn)" : "var(--danger)";
  return <span className="font-mono font-extrabold" style={{ color }}>{value}</span>;
}
