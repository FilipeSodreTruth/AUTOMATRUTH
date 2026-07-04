import Link from "next/link";
import { cn } from "@/lib/utils";

export function Button({
  className, variant = "primary", ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  const variants = {
    primary: "bg-[var(--neon)] text-black hover:brightness-110",
    secondary: "border text-[color:var(--ink)] hover:bg-[color:var(--line)]",
    // Fundo derivado de --danger (escurecido via color-mix) + texto branco fixo:
    // garante contraste AA nos dois temas em vez de texto branco cru sobre --danger
    // (que no escuro e um vermelho claro e falha AA).
    danger: "text-white hover:brightness-110",
    ghost: "text-[color:var(--muted)] hover:bg-[color:var(--line)]"
  };
  const variantStyle =
    variant === "danger"
      ? { background: "color-mix(in srgb, var(--danger) 70%, black)" }
      : !props.disabled && (variant === "secondary" || variant === "ghost")
        ? { borderColor: "var(--line)" }
        : undefined;
  return (
    <button
      className={cn(
        "focus-ring inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
        variants[variant],
        className
      )}
      style={variantStyle}
      {...props}
    />
  );
}

export function LinkButton({ className, href, children }: { className?: string; href: string; children: React.ReactNode }) {
  return (
    <Link
      className={cn("focus-ring inline-flex h-9 items-center justify-center rounded-[10px] bg-[var(--neon)] px-3 text-sm font-medium text-black", className)}
      href={href}
    >
      {children}
    </Link>
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-[14px] border shadow-card", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      {...props}
    />
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn("focus-ring h-10 w-full rounded-[10px] border px-3 text-sm", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn("focus-ring min-h-24 w-full rounded-[10px] border px-3 py-2 text-sm", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn("focus-ring h-10 w-full rounded-[10px] border px-3 text-sm", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}
