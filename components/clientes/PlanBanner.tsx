import { AlertTriangle } from "lucide-react";
import type { ClientUsage } from "@/lib/client-account-db";

// Faixa de carencia: aparece em TODA pagina do cliente enquanto o plano estiver
// em grace, porque nesse estado ele ainda revisa/exporta mas nao importa/gera.
// Server component puro (sem "use client") -> Date chega inteiro.

const date = (d: Date) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function PlanBanner({ usage }: { usage: ClientUsage }) {
  if (usage.state !== "grace") return null;

  return (
    <div
      className="mb-6 flex w-full items-start gap-3 rounded-card border px-4 py-3"
      style={{
        borderColor: "var(--warn)",
        background: "color-mix(in srgb, var(--warn) 15%, transparent)",
      }}
    >
      <AlertTriangle size={18} className="mt-0.5 shrink-0" style={{ color: "var(--warn)" }} />
      <p className="text-sm" style={{ color: "var(--ink)" }}>
        Seu plano terminou — você pode revisar e exportar
        {usage.graceUntil && (
          <> até <span className="font-semibold tabular-nums">{date(usage.graceUntil)}</span></>
        )}
        . Para voltar a importar e gerar, renove com a Truth Commerce.
      </p>
    </div>
  );
}
