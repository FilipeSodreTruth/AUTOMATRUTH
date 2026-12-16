"use client";
import { useState } from "react";
import { Button, Input } from "@/components/ui";

export default function Login({ emailRequired }: { emailRequired: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <main className="grid min-h-screen place-items-center p-5">
    <form className="grid w-full max-w-sm gap-5 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-7"
      onSubmit={async event => {
        event.preventDefault();
        setBusy(true);
        try {
          const response = await fetch(location.pathname + "/sessao", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget)))
          });
          if (response.ok) location.reload();
          else setError(response.status === 429 ? "Aguarde um minuto e tente novamente." : "Confira os dados de acesso.");
        } catch { setError("Falha de conexão. Tente novamente."); }
        finally { setBusy(false); }
      }}>
      <strong>Automa<span className="text-[var(--accent)]">Truth</span></strong>
      <h1 className="text-2xl font-semibold">Acessar vitrine</h1>
      {emailRequired && <label>E-mail<Input name="email" type="email" autoComplete="username" required/></label>}
      <label>Senha<Input name="password" type="password" autoComplete="current-password" required/></label>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>Ver produtos</Button>
    </form>
  </main>;
}
