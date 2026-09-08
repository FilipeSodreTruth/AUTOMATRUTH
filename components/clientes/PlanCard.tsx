import { AlertTriangle } from "lucide-react";
import { Chip, Kicker, Panel, StatTile } from "@/components/hud";
import type { ClientUsage } from "@/lib/client-account-db";
import type { Tone } from "@/lib/hud";

// Server component puro: recebe o uso por props (a pagina ja carregou o usuario
// e chamou getUsageForUser). Sem "use client" -> Date atravessa sem serializacao.

const DAY_MS = 24 * 60 * 60 * 1000;
const LOW_BALANCE_RATIO = 0.1; // <=10% do contratado ja e aviso
const LOW_DAYS = 5;            // prazo curto: renovar antes de travar

const ESTADO: Record<ClientUsage["state"], { tone: Tone; label: string }> = {
  ativa: { tone: "ok", label: "ativa" },
  grace: { tone: "warn", label: "carência" },
  bloqueada: { tone: "danger", label: "bloqueada" },
};

const num = (n: number) => n.toLocaleString("pt-BR");
const date = (d: Date) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function PlanCard({ usage }: { usage: ClientUsage }) {
  const estado = ESTADO[usage.state];

  // Barra de consumo no padrao do UsageGauge (/usage): trilha var(--line) + fill por tom.
  const pct = usage.totalCredits > 0
    ? Math.max(0, Math.min(100, Math.round((usage.consumed / usage.totalCredits) * 100)))
    : 0;
  const barTone: Tone = pct >= 80 ? "danger" : pct >= 50 ? "warn" : "ok";
  const barColor = `var(--${barTone})`;

  const daysLeft = usage.validUntil
    ? Math.ceil((usage.validUntil.getTime() - Date.now()) / DAY_MS)
    : null;
  const lowBalance = usage.balance <= usage.totalCredits * LOW_BALANCE_RATIO;
  const lowDeadline = daysLeft !== null && daysLeft <= LOW_DAYS;
  const warn = lowBalance || lowDeadline;

  return (
    <Panel variant="showcase" className="mb-6 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <Kicker>MEU PLANO</Kicker>
          <h2 className="mt-1 text-base font-semibold" style={{ color: "var(--ink)" }}>
            {usage.accountName}
          </h2>
        </div>
        <Chip tone={estado.tone}>{estado.label}</Chip>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile
          label="Saldo"
          value={num(usage.balance)}
          sub={`de ${num(usage.totalCredits)} cadastros contratados`}
          accent={!warn}
        />
        <StatTile
          label="Em andamento"
          value={num(usage.reserved)}
          sub="produtos importados ainda não finalizados"
        />
        <StatTile
          label="Posso importar"
          value={num(usage.importAvailable)}
          sub="cadastros livres para a próxima planilha"
        />
      </div>

      <div className="mt-5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold" style={{ color: "var(--ink)" }}>Consumo do plano</span>
          <span className="text-xs tabular-nums" style={{ color: "var(--muted)" }}>
            {num(usage.consumed)} de {num(usage.totalCredits)} usados
          </span>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <div className="h-2.5 flex-1 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div className="hud-fill h-full rounded-full" style={{ width: `${pct}%`, background: barColor }} />
          </div>
          <span className="w-14 shrink-0 text-right text-xl font-extrabold tabular-nums" style={{ color: barColor }}>
            {pct}%
          </span>
        </div>
      </div>

      <p className="mt-4 text-xs" style={{ color: "var(--muted)" }}>
        {usage.validUntil
          ? <>Acesso válido até <span className="tabular-nums" style={{ color: "var(--ink)" }}>{date(usage.validUntil)}</span></>
          : "Nenhum pacote contratado ainda."}
        {usage.state === "grace" && usage.graceUntil && (
          <> · carência até <span className="tabular-nums" style={{ color: "var(--warn)" }}>{date(usage.graceUntil)}</span></>
        )}
      </p>

      {warn && (
        <div
          className="mt-4 flex items-center gap-2 rounded-card border p-3"
          style={{
            borderColor: "color-mix(in srgb, var(--warn) 40%, transparent)",
            background: "color-mix(in srgb, var(--warn) 10%, transparent)",
          }}
        >
          <AlertTriangle size={16} className="shrink-0" style={{ color: "var(--warn)" }} />
          <p className="text-sm" style={{ color: "var(--ink)" }}>
            Seu plano está acabando — fale com a Truth para renovar.
          </p>
        </div>
      )}
    </Panel>
  );
}
