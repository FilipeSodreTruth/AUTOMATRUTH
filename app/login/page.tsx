"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Rocket } from "lucide-react";
import { GridBackdrop, Kicker, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Falha no login.");
      }
      const next = searchParams.get("next");
      router.push(next && next.startsWith("/") ? next : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha no login.");
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center p-4" style={{ background: "var(--bg)" }}>
      <GridBackdrop />
      {/* halo verde no topo (glow some no tema claro via --glow) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-64"
        style={{ background: "radial-gradient(60% 100% at 50% 0%, color-mix(in srgb, var(--neon) 18%, transparent), transparent 70%)" }}
      />
      <Panel variant="showcase" className="hud-rise relative z-10 w-full max-w-sm p-8">
        <div className="mb-6 flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-[10px]"
            style={{ background: "var(--neon)", boxShadow: "var(--glow)" }}
          >
            <Rocket size={20} className="text-black" />
          </div>
          <div>
            <p className="text-base font-bold leading-tight" style={{ color: "var(--ink)" }}>Truth Commerce</p>
            <p className="text-xs" style={{ color: "var(--muted)" }}>AutomaTruth · Curadoria e Precificacao</p>
          </div>
        </div>
        <Kicker className="mb-4">ACESSO</Kicker>
        <form onSubmit={submit}>
          <label className="mb-1 block text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>E-mail</label>
          <Input
            className="mb-4"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <label className="mb-1 block text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Senha</label>
          <Input
            className="mb-5"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "Entrando..." : "Entrar"}
          </Button>
          {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
        </form>
      </Panel>
    </div>
  );
}
