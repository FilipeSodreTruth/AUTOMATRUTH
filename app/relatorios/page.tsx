import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker, Panel, StatTile } from "@/components/hud";
import { UserFilter } from "@/components/relatorios/UserFilter";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import {
  buildProductReport,
  listFinalized,
  filterFinalized,
  tallyByUser,
  projectTimeStats,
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
    // So produtos de projetos ATIVOS: exclui os da lixeira (project.deletedAt) e
    // orfaos (projectId nulo, de projetos ja apagados de vez). Antes o relatorio
    // contava produtos de projetos excluidos e eles apareciam cinza na tabela.
    where: { relationType: { not: "variation" }, project: { deletedAt: null } },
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

  const report = buildProductReport(products); // all-time por projeto
  const totalPct = report.totalImported ? Math.round((report.totalFinalized / report.totalImported) * 100) : 0;

  const allFinalized = listFinalized(products);
  const usersForFilter = tallyByUser(allFinalized); // todos os que ja finalizaram algo
  const periodFinalized = filterFinalized(allFinalized, { sinceMs });
  const byUserPeriod = tallyByUser(periodFinalized);

  // Modo usuario focado.
  const userAll = focusUser ? filterFinalized(allFinalized, { email: focusUser }) : [];
  const userProjects = focusUser ? projectTimeStats(userAll) : [];
  const userPeriodCount = focusUser ? filterFinalized(userAll, { sinceMs }).length : 0;
  const userTopProject = userProjects[0]?.finalized ?? 1;

  const periodQS = (p: string) => `?period=${p}${focusUser ? `&user=${encodeURIComponent(focusUser)}` : ""}`;
  const periodNote = period.days ? `nos últimos ${period.days} dias` : "no total";

  return (
    <AppShell>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>RELATÓRIO</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Relatório de produtos</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Finalizado = texto aprovado + 4 fotos. <strong>Importados</strong> = todos os produtos do projeto.
          </p>
        </div>
        {/* Toolbar de filtros */}
        <div className="flex flex-wrap items-center gap-3">
          <UserFilter users={usersForFilter} selected={focusUser} period={period.key} />
          <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: "var(--line)" }}>
            {PERIODS.map((p) => (
              <Link
                key={p.key}
                href={periodQS(p.key)}
                className="rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
                style={p.key === period.key ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}
              >
                {p.label}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {focusUser ? (
        /* ===================== MODO USUÁRIO ===================== */
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            <StatTile label="Finalizados (total)" value={fmt(userAll.length)} sub={`por ${focusUser}`} showcase accent />
            <StatTile label="Projetos" value={fmt(userProjects.length)} sub="que participou" showcase />
            <StatTile label={`Finalizados (${period.label.toLowerCase()})`} value={fmt(userPeriodCount)} sub={periodNote} showcase />
          </div>

          <Panel variant="flat" className="p-5">
            <div className="mb-4 flex items-baseline justify-between">
              <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>
                Projetos de <span style={{ color: "var(--neon)" }}>{focusUser}</span>
              </h2>
              <Link href={`?period=${period.key}`} className="text-xs underline" style={{ color: "var(--muted)" }}>← ver todos os usuários</Link>
            </div>
            {userProjects.length ? (
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Projeto</th>
                    <th className="pb-2 text-right">Finalizados</th>
                    <th className="w-40 pb-2 pl-3">Volume</th>
                    <th className="pb-2 text-right">Tempo total</th>
                    <th className="pb-2 text-right">Média/produto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {userProjects.map((r) => (
                    <tr key={r.projectId ?? r.projectName}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.projectName}</td>
                      <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</td>
                      <td className="py-2 pl-3">
                        <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
                          <div className="h-full rounded-full" style={{ width: `${Math.round((r.finalized / userTopProject) * 100)}%`, background: "var(--neon)" }} />
                        </div>
                      </td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.spanMs)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.avgPerProductMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm" style={{ color: "var(--muted)" }}>Este usuário ainda não finalizou nenhum produto.</p>
            )}
          </Panel>
        </>
      ) : (
        /* ===================== MODO GERAL ===================== */
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            <StatTile label="Importados (total)" value={fmt(report.totalImported)} sub="produtos no sistema" showcase />
            <StatTile label="Finalizados (total)" value={fmt(report.totalFinalized)} sub={`${totalPct}% do importado`} showcase accent />
            <StatTile label={`Finalizados (${period.label.toLowerCase()})`} value={fmt(periodFinalized.length)} sub={periodNote} showcase />
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr] lg:items-start">
            {/* Por projeto */}
            <Panel variant="flat" className="p-5">
              <div className="mb-4 flex items-baseline justify-between">
                <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Por projeto</h2>
                <span className="text-xs" style={{ color: "var(--muted)" }}>{report.byProject.length} projetos</span>
              </div>
              {report.byProject.length ? (
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                    <tr>
                      <th className="pb-2">Projeto</th>
                      <th className="pb-2 text-right">Import.</th>
                      <th className="pb-2 text-right">Final.</th>
                      <th className="w-32 pb-2 pl-3">Progresso</th>
                      <th className="pb-2 text-right">Tempo</th>
                      <th className="pb-2 text-right">Média</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--line)]">
                    {report.byProject.map((r) => {
                      return (
                        <tr key={r.projectId ?? r.projectName}>
                          <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.projectName}</td>
                          <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(r.imported)}</td>
                          <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</td>
                          <td className="py-2 pl-3">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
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
              ) : (
                <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto ainda.</p>
              )}
            </Panel>

            {/* Ranking por usuário (periodo) */}
            <Panel variant="showcase" className="p-5 lg:sticky lg:top-4">
              <h2 className="mb-1 text-base font-semibold" style={{ color: "var(--ink)" }}>Ranking por usuário</h2>
              <p className="mb-4 text-xs" style={{ color: "var(--muted)" }}>Finalizados {periodNote} · clique para ver os projetos</p>
              {byUserPeriod.length ? (
                <ul className="space-y-1">
                  {byUserPeriod.map((r, i) => (
                    <li key={r.email} className="flex items-center gap-2 border-b py-1.5 text-sm last:border-0" style={{ borderColor: "var(--line)" }}>
                      <span className="w-5 shrink-0 text-xs tabular-nums" style={{ color: "var(--muted)" }}>{i + 1}</span>
                      <Link href={`?period=${period.key}&user=${encodeURIComponent(r.email)}`} className="flex-1 truncate hover:underline" style={{ color: "var(--ink)" }} title={r.email}>
                        {r.email}
                      </Link>
                      <span className="shrink-0 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm" style={{ color: "var(--muted)" }}>Nada finalizado no período.</p>
              )}
            </Panel>
          </div>
        </>
      )}
    </AppShell>
  );
}
