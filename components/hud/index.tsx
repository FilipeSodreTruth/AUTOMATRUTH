"use client";

import { NavReopenButton } from "@/components/AppShell";
import { cn } from "@/lib/utils";
import { scoreTone, sparklinePoints, type Tone } from "@/lib/hud";

// Kicker: rotulo editorial com caixa alta e tracking amplo.
//
// Hospeda tambem o botao de reabrir o menu (`NavReopenButton`, invisivel enquanto
// o menu esta aberto): o Kicker abre o cabecalho de praticamente toda tela, entao
// e o unico lugar que dava pra ancorar o botao de uma vez, do lado do titulo, em
// vez do antigo flutuante solto no canto. `semMenu` para os Kickers que NAO sao
// cabecalho de tela (dentro de card/painel) - la o botao seria um segundo botao
// na mesma pagina.
export function Kicker({ children, className, semMenu }: { children: React.ReactNode; className?: string; semMenu?: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      {!semMenu && <NavReopenButton className="-ml-1 shrink-0" />}
      <p className={cn("font-sans text-[11px] font-bold uppercase tracking-[.25em]", className)} style={{ color: "var(--muted)" }}>
        {children}
      </p>
    </div>
  );
}

// Panel: cartao editorial. variant "flat" (bancada) | "showcase" (vitrine).
export function Panel({
  className, variant = "flat", style, ...props
}: React.HTMLAttributes<HTMLDivElement> & { variant?: "flat" | "showcase" }) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-card border",
        variant === "showcase" && "shadow-soft",
        className
      )}
      style={{ borderColor: "var(--line)", background: "var(--panel)", ...style }}
      {...props}
    />
  );
}

// CountUp: hoje renderiza o valor direto, formatado. A animacao de contagem
// morreu (registro de produto: motion transmite estado, nao decoracao; e o
// numero "dancava" de largura). API preservada para os consumidores.
export function CountUp({ value, className }: { value: number; duration?: number; className?: string }) {
  return <span className={className}>{value.toLocaleString("pt-BR")}</span>;
}

// Sparkline: mini grafico a partir de number[].
export function Sparkline({ values, className, w = 100, h = 24 }: { values: number[]; className?: string; w?: number; h?: number }) {
  const points = sparklinePoints(values, w, h);
  if (!points) return null;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={className} aria-hidden>
      <polyline points={points} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// StatTile: numero gigante + label + sparkline opcional. accent -> verde.
export function StatTile({
  label, value, sub, accent = false, spark, showcase = false, className
}: { label: string; value: React.ReactNode; sub?: React.ReactNode; accent?: boolean; spark?: number[]; showcase?: boolean; className?: string }) {
  return (
    <Panel variant={showcase ? "showcase" : "flat"} className={cn("p-4", showcase && "hud-rise", className)}>
      <p className="font-sans text-[11px] uppercase tracking-[.14em]" style={{ color: "var(--muted)" }}>{label}</p>
      <div
        className="mt-1.5 text-3xl font-semibold leading-none tabular-nums"
        style={{ color: accent ? "var(--green-text)" : "var(--ink)" }}
      >
        {value}
      </div>
      {sub && <p className="mt-1.5 text-xs" style={{ color: "var(--muted)" }}>{sub}</p>}
      {spark && spark.length > 0 && <div className="mt-2"><Sparkline values={spark} /></div>}
    </Panel>
  );
}

// LaneBar: barra de fila com trilha suave e preenchimento editorial.
export function LaneBar({ label, pct, animate = false }: { label: string; pct: number; animate?: boolean }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="w-14 shrink-0 font-sans text-[11px]" style={{ color: "var(--muted)" }}>{label}</span>
      <div className="h-[7px] flex-1 overflow-hidden rounded-[4px]" style={{ background: "var(--panel-inset)" }}>
        <div
          className={cn("h-full rounded-[4px]", animate && "hud-fill")}
          style={{ width: `${clamped}%`, background: "var(--accent)" }}
        />
      </div>
      <span className="w-8 text-right font-sans text-[11px] font-bold" style={{ color: "var(--ink)" }}>{clamped}%</span>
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
export function Chip({ tone = "muted", title, children }: { tone?: Tone; title?: string; children: React.ReactNode }) {
  const v = TONE_VAR[tone];
  const isMuted = tone === "muted";
  return (
    <span
      title={title}
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold tracking-[.04em]"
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

// Score: numero semibold colorido por faixa.
export function Score({ value, highMin, mediumMin }: { value: number; highMin?: number; mediumMin?: number }) {
  const tone = scoreTone(value, highMin, mediumMin);
  const color = tone === "ok" ? "var(--ok)" : tone === "warn" ? "var(--warn)" : "var(--danger)";
  return <span className="font-sans font-semibold" style={{ color }}>{value}</span>;
}
