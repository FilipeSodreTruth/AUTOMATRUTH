import Link from "next/link";
import { Panel, StatTile } from "@/components/hud";
import { usdToBrl } from "@/lib/image-cost";
import {
  groupPaid,
  groupPaidByPeriod,
  summarizePaid,
  type PaidBucket,
  type PaidGroupBy,
  type PaidLogEntry,
} from "@/lib/paid-image-report";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const usd = (n: number) => `$${n.toFixed(2)}`;
const brl = (n: number) => `R$${n.toFixed(2).replace(".", ",")}`;

export type PaidUltima = {
  createdAt: Date;
  projectName: string | null;
  teamName: string | null;
  slot: string;
} | null;

// Link estilizado de filtro (view/period/bucket). Server component puro: o toggle e
// via querystring, sem JS de cliente.
function FilterLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-full border px-3 py-1 text-xs font-semibold"
      style={{
        borderColor: active ? "var(--green-text)" : "var(--line)",
        color: active ? "var(--green-text)" : "var(--muted)",
        background: active ? "color-mix(in srgb, var(--green-text) 12%, transparent)" : "transparent",
      }}
    >
      {children}
    </Link>
  );
}

// "Rodando" = gerou nos ultimos 15 min. O worker faz uma imagem a cada ~10s quando
// tem fila, entao 15 min de silencio ja significa fila vazia ou worker parado.
const RODANDO_MS = 15 * 60_000;

function StatusWorker({ ultima }: { ultima: PaidUltima }) {
  if (!ultima) {
    return (
      <p className="text-sm" style={{ color: "var(--muted)" }}>
        Nenhuma imagem paga registrada ainda.
      </p>
    );
  }
  const ms = Date.now() - new Date(ultima.createdAt).getTime();
  const rodando = ms < RODANDO_MS;
  const min = Math.floor(ms / 60_000);
  const quando =
    min < 1 ? "agora" : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)} h` : `há ${Math.floor(min / 1440)} d`;
  const cor = rodando ? "var(--ok)" : "var(--muted)";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="inline-flex items-center gap-2 font-semibold" style={{ color: cor }}>
        <span className="inline-block h-2 w-2 rounded-full" style={{ background: cor }} />
        {rodando ? "Gerando agora" : "Parado"}
      </span>
      <span style={{ color: "var(--muted)" }}>
        última {quando} · {ultima.projectName || "sem projeto"}
        {ultima.teamName ? ` · ${ultima.teamName}` : ""} · {ultima.slot.replace(/^\d-/, "")}
      </span>
    </div>
  );
}

export function PaidImagesSection({
  logs,
  ultima,
  view,
  period,
  bucket,
  rate,
}: {
  logs: PaidLogEntry[];
  ultima: PaidUltima;
  view: PaidGroupBy;
  period: number | null;
  bucket: PaidBucket;
  rate: number;
}) {
  const summary = summarizePaid(logs);
  const groups = groupPaid(logs, view);
  const serie = groupPaidByPeriod(logs, bucket);
  // Barra proporcional ao maior bucket do periodo — leitura relativa, nao absoluta.
  const maiorGasto = serie.reduce((m, r) => Math.max(m, r.costUsd), 0);
  const periodKey = period === 7 ? "7" : period === 30 ? "30" : "all";
  const q = (v: string, p: string, b: string = bucket) => `/usage?view=${v}&period=${p}&bucket=${b}`;
  const rotuloGrupo = view === "team" ? "Time" : view === "user" ? "Usuário" : "Projeto";

  return (
    <section>
      <div className="flex flex-wrap items-center gap-2">
        <FilterLink href={q(view, "7")} active={period === 7}>7 dias</FilterLink>
        <FilterLink href={q(view, "30")} active={period === 30}>30 dias</FilterLink>
        <FilterLink href={q(view, "all")} active={period === null}>Tudo</FilterLink>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Gasto no período"
          value={`${usd(summary.costUsd)} · ${brl(usdToBrl(summary.costUsd, rate))}`}
          showcase
          accent
        />
        <StatTile label="Imagens pagas" value={fmt(summary.images)} showcase />
        <StatTile label="Projetos com foto" value={fmt(summary.projetos)} showcase />
        <StatTile
          label="Custo por produto"
          value={`${usd(summary.usdPorProduto)} · ${brl(usdToBrl(summary.usdPorProduto, rate))}`}
          showcase
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          {fmt(summary.produtos)} produtos com foto paga · {usd(summary.avgUsd)} por imagem ·
          {" "}{brl(usdToBrl(summary.avgUsd, rate))} a R${rate.toFixed(2).replace(".", ",")}/US$
        </p>
        <StatusWorker ultima={ultima} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel variant="showcase" className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Onde o dinheiro foi</h3>
            <div className="flex flex-wrap items-center gap-2">
              <FilterLink href={q("team", periodKey)} active={view === "team"}>Time</FilterLink>
              <FilterLink href={q("user", periodKey)} active={view === "user"}>Usuário</FilterLink>
              <FilterLink href={q("project", periodKey)} active={view === "project"}>Projeto</FilterLink>
            </div>
          </div>
          {groups.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">{rotuloGrupo}</th>
                    <th className="pb-2 text-right">Imagens</th>
                    <th className="pb-2 text-right">Gasto</th>
                    <th className="pb-2 text-right">Média/img</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {groups.map((g) => (
                    <tr key={g.key}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{g.label}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(g.images)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>
                        {usd(g.costUsd)} <span style={{ color: "var(--muted)" }}>· {brl(usdToBrl(g.costUsd, rate))}</span>
                      </td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{usd(g.avgUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma imagem paga no periodo.</p>
          )}
        </Panel>

        <Panel variant="flat" className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Gasto ao longo do tempo</h3>
            <div className="flex flex-wrap items-center gap-2">
              <FilterLink href={q(view, periodKey, "day")} active={bucket === "day"}>Dia</FilterLink>
              <FilterLink href={q(view, periodKey, "week")} active={bucket === "week"}>Semana</FilterLink>
              <FilterLink href={q(view, periodKey, "month")} active={bucket === "month"}>Mês</FilterLink>
            </div>
          </div>
          {serie.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">{bucket === "month" ? "Mês" : bucket === "week" ? "Semana" : "Dia"}</th>
                    <th className="pb-2 w-1/3" />
                    <th className="pb-2 text-right">Imagens</th>
                    <th className="pb-2 text-right">Gasto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {serie.map((r) => (
                    <tr key={r.key}>
                      <td className="py-2 font-medium tabular-nums" style={{ color: "var(--ink)" }}>{r.label}</td>
                      <td className="py-2 pr-4">
                        <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${maiorGasto ? (r.costUsd / maiorGasto) * 100 : 0}%`,
                              background: "var(--neon)",
                            }}
                          />
                        </div>
                      </td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(r.images)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>
                        {usd(r.costUsd)} <span style={{ color: "var(--muted)" }}>· {brl(usdToBrl(r.costUsd, rate))}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
                Agrupado no horário de Brasília. A Usage da OpenAI mostra UTC — um lote que roda depois das 21h
                aparece no dia seguinte lá, e no dia certo aqui.
              </p>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma imagem paga no periodo.</p>
          )}
        </Panel>
      </div>
    </section>
  );
}
