import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Chip, Kicker, Panel, StatTile } from "@/components/hud";
import type { Tone } from "@/lib/hud";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { PaidImagesSection } from "@/components/usage/PaidImagesSection";

export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("pt-BR");

function resetsLabel(date: Date | null) {
  if (!date) return "";
  const ms = date.getTime() - Date.now();
  if (ms <= 0) return "ja resetou";
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `reseta em ${h}h${String(m).padStart(2, "0")}` : `reseta em ${m}min`;
}

// Gauge de console: barra + % em mono, cor por faixa (>=80 perigo, >=50 atencao, resto ok).
// Estilo inspirado em LaneBar (hud/index.tsx), mas com cor por tom porque o sinal de risco
// do limite Codex e parte da funcao (nao so decoracao).
function UsageGauge({ label, percent, resetsAt }: { label: string; percent: number | null; windowMin: number | null; resetsAt: Date | null }) {
  const pct = Math.max(0, Math.min(100, percent ?? 0));
  const tone: Tone = pct >= 80 ? "danger" : pct >= 50 ? "warn" : "ok";
  const color = `var(--${tone})`;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold" style={{ color: "var(--ink)" }}>{label}</span>
        {resetsAt && <Chip tone={tone}>{resetsLabel(resetsAt)}</Chip>}
      </div>
      <div className="mt-2 flex items-center gap-3">
        <div className="h-2.5 flex-1 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
          <div
            className="hud-fill h-full rounded-full"
            style={{ width: `${pct}%`, background: color, boxShadow: pct > 0 ? "var(--glow)" : "none" }}
          />
        </div>
        <span className="w-14 shrink-0 text-right font-mono text-xl font-extrabold" style={{ color }}>{pct}%</span>
      </div>
    </div>
  );
}

export default async function UsagePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; period?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  const sp = await searchParams;
  const view: "team" | "user" = sp.view === "user" ? "user" : "team";
  const period: number | null = sp.period === "7" ? 7 : sp.period === "all" ? null : 30;

  // Snapshot de limites do proprio usuario (cada pessoa tem a conta Codex dela).
  const usage = await prisma.codexUsage.findUnique({ where: { id: user.id } });

  const images = await prisma.productImage.findMany({
    where: { tokensTotal: { not: null } },
    select: {
      tokensTotal: true,
      productReview: {
        select: { id: true, originalName: true, project: { select: { name: true, ownerId: true } } }
      }
    }
  });
  const visible = images.filter((i) => isAdmin(user) || i.productReview.project?.ownerId === user.id);

  const totalTokens = visible.reduce((n, i) => n + (i.tokensTotal || 0), 0);
  const totalImages = visible.length;
  const avg = totalImages ? Math.round(totalTokens / totalImages) : 0;

  const byProject = new Map<string, { name: string; tokens: number; images: number }>();
  const byProduct = new Map<string, { name: string; tokens: number; images: number }>();
  for (const i of visible) {
    const projName = i.productReview.project?.name || "(sem projeto)";
    const pj = byProject.get(projName) || { name: projName, tokens: 0, images: 0 };
    pj.tokens += i.tokensTotal || 0;
    pj.images += 1;
    byProject.set(projName, pj);

    const pid = i.productReview.id;
    const pd = byProduct.get(pid) || { name: i.productReview.originalName, tokens: 0, images: 0 };
    pd.tokens += i.tokensTotal || 0;
    pd.images += 1;
    byProduct.set(pid, pd);
  }
  const projectRows = [...byProject.values()].sort((a, b) => b.tokens - a.tokens);
  const productRows = [...byProduct.values()].sort((a, b) => b.tokens - a.tokens).slice(0, 30);

  // Ledger de imagens PAGAS (OpenAI). Admin ve tudo; operador so as proprias linhas
  // (mesmo criterio de visibilidade do bloco Codex acima).
  const paidWhere = {
    ...(isAdmin(user) ? {} : { userId: user.id }),
    ...(period ? { createdAt: { gte: new Date(Date.now() - period * 86400000) } } : {}),
  };
  const paidLogs = await prisma.paidImageLog.findMany({
    where: paidWhere,
    select: { teamId: true, teamName: true, userId: true, userEmail: true, costUsd: true },
  });
  const paidRecent = await prisma.paidImageLog.findMany({
    where: paidWhere,
    select: { id: true, createdAt: true, productName: true, slot: true, userEmail: true, teamName: true, costUsd: true },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  const rate = Number(process.env.BRL_PER_USD || 5.5);

  return (
    <AppShell>
      <div className="mb-6">
        <Kicker>CODEX</Kicker>
        <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Uso — Codex & OpenAI</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Codex (assinatura, sem custo por imagem) na parte de cima; imagens PAGAS pela API OpenAI (uma chave por time) logo abaixo.
        </p>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label="Imagens" value={fmt(totalImages)} showcase />
        <StatTile label="Tokens" value={fmt(totalTokens)} showcase accent />
        <StatTile label="Por imagem" value={fmt(avg)} showcase />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Panel variant="showcase" className="p-5">
          <h2 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Limites da assinatura</h2>
          {usage ? (
            <div className="space-y-5">
              <UsageGauge
                label={`Janela de ${usage.primaryWindowMin ? Math.round(usage.primaryWindowMin / 60) : 5}h (a "sessao")`}
                percent={usage.primaryPercent}
                windowMin={usage.primaryWindowMin}
                resetsAt={usage.primaryResetsAt}
              />
              <UsageGauge
                label={`Janela semanal (${usage.secondaryWindowMin ? Math.round(usage.secondaryWindowMin / 1440) : 7} dias)`}
                percent={usage.secondaryPercent}
                windowMin={usage.secondaryWindowMin}
                resetsAt={usage.secondaryResetsAt}
              />
              <p className="font-mono text-xs" style={{ color: "var(--muted)" }}>
                Plano: {usage.planType || "-"} · atualizado {new Date(usage.updatedAt).toLocaleString("pt-BR")}
              </p>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Sem dados ainda. Rode o robo de imagens para popular os limites.</p>
          )}
        </Panel>

        <Panel variant="flat" className="p-5">
          <h2 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por projeto</h2>
          {projectRows.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Projeto</th>
                    <th className="pb-2 text-right">Imagens</th>
                    <th className="pb-2 text-right">Tokens</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {projectRows.map((r) => (
                    <tr key={r.name}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.name}</td>
                      <td className="py-2 text-right font-mono" style={{ color: "var(--muted)" }}>{fmt(r.images)}</td>
                      <td className="py-2 text-right font-mono" style={{ color: "var(--muted)" }}>{fmt(r.tokens)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma imagem gerada ainda.</p>
          )}
        </Panel>
      </div>

      <Panel variant="flat" className="mt-6 p-5">
        <h2 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por produto (top 30)</h2>
        {productRows.length ? (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                <tr>
                  <th className="pb-2">Produto</th>
                  <th className="pb-2 text-right">Imagens</th>
                  <th className="pb-2 text-right">Tokens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]">
                {productRows.map((r, idx) => (
                  <tr key={idx}>
                    <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.name}</td>
                    <td className="py-2 text-right font-mono" style={{ color: "var(--muted)" }}>{fmt(r.images)}</td>
                    <td className="py-2 text-right font-mono" style={{ color: "var(--muted)" }}>{fmt(r.tokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma imagem gerada ainda.</p>
        )}
      </Panel>

      <PaidImagesSection
        logs={paidLogs}
        recent={paidRecent}
        view={view}
        period={period}
        rate={rate}
        admin={isAdmin(user)}
      />
    </AppShell>
  );
}
