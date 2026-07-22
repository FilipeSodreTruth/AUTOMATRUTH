"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Panel } from "@/components/hud";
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
    <div className="flex min-h-screen items-center justify-center p-4" style={{ background: "var(--bg)" }}>
      <Panel variant="showcase" className="hud-rise w-full max-w-sm p-8">
        {/* Marca no primeiro contato: logo preta no claro, branca no escuro. */}
        <img src="/logo-truth-preta.png" alt="Truth Commerce" className="logo-light mb-5 h-11 w-auto" />
        <img src="/logo-truth-branca.png" alt="Truth Commerce" className="logo-dark mb-5 h-11 w-auto" />
        <h1 className="text-3xl font-serif leading-tight" style={{ color: "var(--ink)" }}>
          Entre na sua conta
        </h1>
        <p className="mb-6 mt-2 text-sm" style={{ color: "var(--muted)" }}>
          Acesse o AutomaTruth para continuar.
        </p>
        <form onSubmit={submit}>
          <label className="mb-1 block text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>E-mail</label>
          <Input
            className="mb-4"
            type="email"
            autoComplete="email"
            autoFocus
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
          {error && <p role="status" aria-live="polite" className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
          <p className="mt-4 text-xs" style={{ color: "var(--muted)" }}>
            Esqueceu a senha? Peça ao administrador da sua equipe para redefinir.
          </p>
        </form>
      </Panel>
    </div>
  );
}
