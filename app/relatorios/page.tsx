import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker, Panel, StatTile } from "@/components/hud";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import {
  buildProductReport,
  listFinalized,
  filterFinalized,
  tallyByUser,
  tallyByProject,
  formatDuration,
  type ReportProduct
} from "@/lib/product-report";

export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("pt-BR");

const PERIODS = [
  { key: "7", label: "Semana", days: 7 },
  { key: "30", label: "Mês", days: 30 },
  { key: "all", label: "Tudo", days: null }
] as const;

export default async function RelatoriosPage({
  searchParams
}: {
  searchParams: Promise<{ period?: string; user?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  const sp = await searchParams;
  const period = PERIODS.find((p) => p.key === sp.period) ?? PERIODS[1]; // default: Mês
  const focusUser = sp.user?.trim() || null;
  const sinceMs = period.days ? Date.now() - period.days * 86400000 : undefined;

  const rows = await prisma.productReview.findMany({
    where: { relationType: { not: "variation" } },
    select: {
      id: true,
      projectId: true,
      createdAt: true,
      updatedAt: true,
      ownImages: true,
      project: { select: { name: true } },
      aiGenerations: {
        orderBy: { createdAt: "desc" },
        select: { status: true, titleSeo: true, descriptionHtml: true, approvedByEmail: true, approvedAt: true, createdAt: true, updatedAt: true }
      },
      images: { select: { status: true, updatedAt: true } }
    }
  });

  const products: ReportProduct[] = rows.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    projectName: r.project?.name ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    ownImages: r.ownImages,
    aiGenerations: r.aiGenerations,
    images: r.images
  }));

  // Tabela por projeto (ALL-TIME): importados, finalizados, %, tempo, media.
  const report = buildProductReport(products);
  const totalPct = report.totalImported ? Math.round((report.totalFinalized / report.totalImported) * 100) : 0;

  // Produtividade no PERIODO (seccao a parte).
  const allFinalized = listFinalized(products);
  const periodFinalized = filterFinalized(allFinalized, { sinceMs });
  const byUserPeriod = tallyByUser(periodFinalized);
  const focusFinalized = focusUser ? filterFinalized(periodFinalized, { email: focusUser }) : [];
  const focusByProject = focusUser ? tallyByProject(focusFinalized) : [];

  const periodQS = (p: string) => `?period=${p}${focusUser ? `&user=${encodeURIComponent(focusUser)}` : ""}`;

  return (
    <AppShell>
      <div className="mb-6">
        <Kicker>RELATÓRIO</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Relatório de produtos</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Finalizado = texto aprovado + 4 fotos. <strong>Importados</strong> = todos os produtos do projeto.
        </p>
      </div>

      {/* KPIs all-time (Truth inteira) */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label="Importados (total)" value={fmt(report.totalImported)} showcase />
        <StatTile label="Finalizados (total)" value={fmt(report.totalFinalized)} showcase accent />
        <StatTile label="% finalizado" value={`${totalPct}%`} showcase />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr] lg:items-start">
        {/* Por projeto (all-time) */}
        <Panel variant="flat" className="p-5">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Por projeto</h2>
            <span className="text-xs" style={{ color: "var(--muted)" }}>{report.byProject.length} projetos</span>
          </div>
          {report.byProject.length ? (
            <div className="max-h-[68vh] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 border-b text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2 pt-1">Projeto</th>
                    <th className="pb-2 pt-1 text-right">Import.</th>
                    <th className="pb-2 pt-1 text-right">Final.</th>
                    <th className="pb-2 pt-1 pl-3">Progresso</th>
                    <th className="pb-2 pt-1 text-right">Tempo</th>
                    <th className="pb-2 pt-1 text-right">Média</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {report.byProject.map((r) => {
                    const done = r.finalized > 0;
                    return (
                      <tr key={r.projectId ?? r.projectName}>
                        <td className="py-2 font-medium" style={{ color: done ? "var(--ink)" : "var(--muted)" }}>{r.projectName}</td>
                        <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(r.imported)}</td>
                        <td className="py-2 text-right tabular-nums" style={{ color: done ? "var(--ink)" : "var(--muted)" }}>{fmt(r.finalized)}</td>
                        <td className="py-2 pl-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-full min-w-[48px] overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
                              <div className="h-full rounded-full" style={{ width: `${r.pct}%`, background: r.pct >= 100 ? "var(--ok)" : "var(--neon)" }} />
                            </div>
                            <span className="w-9 shrink-0 text-right text-xs tabular-nums" style={{ color: "var(--muted)" }}>{r.pct}%</span>
                          </div>
                        </td>
                        <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.spanMs)}</td>
                        <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.avgPerProductMs)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto ainda.</p>
          )}
        </Panel>

        {/* Produtividade no periodo (coluna fixa) */}
        <Panel variant="showcase" className="p-5 lg:sticky lg:top-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Produtividade</h2>
            <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: "var(--line)" }}>
              {PERIODS.map((p) => (
                <Link
                  key={p.key}
                  href={periodQS(p.key)}
                  className="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
                  style={p.key === period.key ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}
                >
                  {p.label}
                </Link>
              ))}
            </div>
          </div>

          <div className="mb-4">
            <div className="text-3xl font-bold tabular-nums" style={{ color: "var(--ink)" }}>{fmt(periodFinalized.length)}</div>
            <div className="text-xs" style={{ color: "var(--muted)" }}>
              finalizados {period.days ? `nos últimos ${period.days} dias` : "no total"} — toda a Truth
            </div>
          </div>

          {focusUser ? (
            <>
              <div className="mb-2 flex items-center justify-between gap-2 text-sm">
                <span className="truncate font-medium" style={{ color: "var(--ink)" }} title={focusUser}>{focusUser}</span>
                <Link href={`?period=${period.key}`} className="shrink-0 text-xs underline" style={{ color: "var(--muted)" }}>← todos</Link>
              </div>
              {focusByProject.length ? (
                <ul className="space-y-1">
                  {focusByProject.map((r) => (
                    <li key={r.projectId ?? r.projectName} className="flex items-center justify-between gap-2 border-b py-1.5 text-sm last:border-0" style={{ borderColor: "var(--line)" }}>
                      <span className="truncate" style={{ color: "var(--ink)" }}>{r.projectName}</span>
                      <span className="shrink-0 tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm" style={{ color: "var(--muted)" }}>Nada finalizado por este usuário no período.</p>
              )}
            </>
          ) : byUserPeriod.length ? (
            <>
              <p className="mb-2 text-xs uppercase" style={{ color: "var(--muted)" }}>Por usuário</p>
              <ul className="space-y-1">
                {byUserPeriod.map((r) => (
                  <li key={r.email} className="flex items-center justify-between gap-2 border-b py-1.5 text-sm last:border-0" style={{ borderColor: "var(--line)" }}>
                    <Link href={`?period=${period.key}&user=${encodeURIComponent(r.email)}`} className="truncate hover:underline" style={{ color: "var(--ink)" }} title={r.email}>
                      {r.email}
                    </Link>
                    <span className="shrink-0 tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nada finalizado no período.</p>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
