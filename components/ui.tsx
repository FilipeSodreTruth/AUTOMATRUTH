import React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function Button({
  className, variant = "primary", style, ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  const variants = {
    primary: "text-[color:var(--accent-ink)] hover:brightness-[1.05]",
    secondary: "border-[1.5px] text-[color:var(--ink)] hover:bg-[color:var(--panel-inset)]",
    danger: "text-[color:var(--danger-ink)] hover:brightness-[1.05]",
    ghost: "text-[color:var(--muted)] hover:bg-[color:var(--panel-inset)]"
  };
  const variantStyle =
    variant === "primary"
      ? { background: "var(--accent-grad)", boxShadow: "0 2px 8px rgb(var(--accent-rgb) / .25)" }
      : variant === "secondary"
        ? { borderColor: "var(--ink)", background: "transparent" }
        : variant === "danger"
          ? { background: "var(--danger-solid)" }
          : { background: "transparent" };
  return (
    <button
      className={cn(
        "focus-ring inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
        variants[variant],
        className
      )}
      style={{ ...variantStyle, ...style }}
      {...props}
    />
  );
}

export function LinkButton({ className, href, children, prefetch }: { className?: string; href: string; children: React.ReactNode; prefetch?: boolean }) {
  return (
    <Link
      className={cn("focus-ring inline-flex h-9 items-center justify-center rounded-full px-3 text-sm font-medium text-[color:var(--accent-ink)] transition hover:brightness-[1.05]", className)}
      href={href}
      prefetch={prefetch}
      style={{ background: "var(--accent-grad)", boxShadow: "0 2px 8px rgb(var(--accent-rgb) / .25)" }}
    >
      {children}
    </Link>
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-card border shadow-soft", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      {...props}
    />
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn("focus-ring h-10 w-full rounded-control px-3 text-sm placeholder:text-[color:var(--muted)]", className)}
      style={{ border: "1.5px solid var(--line-neutral)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn("focus-ring min-h-24 w-full rounded-control px-3 py-2 text-sm placeholder:text-[color:var(--muted)]", className)}
      style={{ border: "1.5px solid var(--line-neutral)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn("focus-ring h-10 w-full rounded-control px-3 text-sm placeholder:text-[color:var(--muted)]", className)}
      style={{ border: "1.5px solid var(--line-neutral)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}
