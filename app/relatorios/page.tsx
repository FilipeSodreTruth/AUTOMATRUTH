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
  type FinalizedProduct,
  type ReportProduct
} from "@/lib/product-report";
import { resolveGroups, tallyByGroup, GROUP_NAMES } from "@/lib/report-groups";

export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("pt-BR");

const PERIODS = [
  { key: "7", label: "Semana", days: 7 },
  { key: "30", label: "Mês", days: 30 },
  { key: "all", label: "Tudo", days: null }
] as const;

// Tabela "por projeto" reaproveitada nos modos usuario e grupo (mesmas colunas).
function ProjectBreakdown({ rows }: { rows: ReturnType<typeof projectTimeStats> }) {
  const top = rows[0]?.finalized ?? 1;
  return (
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
        {rows.map((r) => (
          <tr key={r.projectId ?? r.projectName}>
            <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.projectName}</td>
            <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</td>
            <td className="py-2 pl-3">
              <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
                <div className="h-full rounded-full" style={{ width: `${Math.round((r.finalized / top) * 100)}%`, background: "var(--neon)" }} />
              </div>
            </td>
            <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.spanMs)}</td>
            <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.avgPerProductMs)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default async function RelatoriosPage({
  searchParams
}: {
  searchParams: Promise<{ period?: string; user?: string; group?: string; by?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  const sp = await searchParams;
  const period = PERIODS.find((p) => p.key === sp.period) ?? PERIODS[1]; // default: Mês
  const focusUser = sp.user?.trim() || null;
  const focusGroup = sp.group && GROUP_NAMES.includes(sp.group) ? sp.group : null;
  const by = sp.by === "group" ? "group" : "user";
  const sinceMs = period.days ? Date.now() - period.days * 86400000 : undefined;

  const [rows, dbUsers] = await Promise.all([
    prisma.productReview.findMany({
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
        images: { select: { slot: true, status: true, updatedAt: true } }
      }
    }),
    prisma.user.findMany({ select: { email: true, name: true } })
  ]);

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

  const report = buildProductReport(products);
  const totalPct = report.totalImported ? Math.round((report.totalFinalized / report.totalImported) * 100) : 0;

  const { emailToGroup, groupToEmails } = resolveGroups(dbUsers);
  const allFinalized = listFinalized(products);
  const usersForFilter = tallyByUser(allFinalized);
  const periodFinalized = filterFinalized(allFinalized, { sinceMs });
  const byUserPeriod = tallyByUser(periodFinalized);
  const byGroupPeriod = tallyByGroup(periodFinalized, emailToGroup);

  const periodNote = period.days ? `nos últimos ${period.days} dias` : "no total";

  // Constroi a URL preservando o que faz sentido. null limpa, undefined mantem.
  const withParams = (o: { period?: string; user?: string | null; group?: string | null; by?: string }) => {
    const p = o.period ?? period.key;
    const u = o.user !== undefined ? o.user : focusUser;
    const g = o.group !== undefined ? o.group : focusGroup;
    const b = o.by !== undefined ? o.by : by;
    const parts = [`period=${p}`];
    if (u) parts.push(`user=${encodeURIComponent(u)}`);
    if (g) parts.push(`group=${encodeURIComponent(g)}`);
    if (b === "group") parts.push("by=group");
    return `?${parts.join("&")}`;
  };

  // Conjunto focado (usuario OU grupo).
  const focusEmails = focusGroup ? new Set(groupToEmails.get(focusGroup) ?? []) : null;
  const focusAll: FinalizedProduct[] = focusUser
    ? filterFinalized(allFinalized, { email: focusUser })
    : focusEmails
      ? allFinalized.filter((f) => focusEmails.has(f.creditedEmail))
      : [];
  const focusPeriodCount = focusUser || focusGroup ? filterFinalized(focusAll, { sinceMs }).length : 0;
  const focusProjects = focusUser || focusGroup ? projectTimeStats(focusAll) : [];
  const focusMembers = focusGroup ? tallyByUser(focusAll) : [];
  const focusLabel = focusUser ?? focusGroup ?? "";

  return (
    <AppShell role={user.role}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>RELATÓRIO</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Relatório de produtos</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Finalizado = texto aprovado + 4 fotos. <strong>Importados</strong> = todos os produtos do projeto.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <UserFilter users={usersForFilter} selected={focusUser} period={period.key} />
          <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: "var(--line)" }}>
            {PERIODS.map((p) => (
              <Link
                key={p.key}
                href={withParams({ period: p.key })}
                className="rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
                style={p.key === period.key ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}
              >
                {p.label}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {focusUser || focusGroup ? (
        /* ===================== MODO FOCADO (usuário ou grupo) ===================== */
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-3">
            <StatTile label="Finalizados (total)" value={fmt(focusAll.length)} sub={focusUser ? `por ${focusLabel}` : `grupo ${focusLabel}`} showcase accent />
            <StatTile label={focusGroup ? "Membros ativos" : "Projetos"} value={fmt(focusGroup ? focusMembers.length : focusProjects.length)} sub={focusGroup ? "com finalizações" : "que participou"} showcase />
            <StatTile label={`Finalizados (${period.label.toLowerCase()})`} value={fmt(focusPeriodCount)} sub={periodNote} showcase />
          </div>

          <div className={focusGroup ? "grid gap-6 lg:grid-cols-[1.6fr_1fr] lg:items-start" : ""}>
            <Panel variant="flat" className="p-5">
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>
                  Projetos {focusGroup ? "do grupo " : "de "}<span style={{ color: "var(--neon)" }}>{focusLabel}</span>
                </h2>
                <Link href={withParams({ user: null, group: null })} className="shrink-0 text-xs underline" style={{ color: "var(--muted)" }}>← ver todos</Link>
              </div>
              {focusProjects.length ? (
                <ProjectBreakdown rows={focusProjects} />
              ) : (
                <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto finalizado.</p>
              )}
            </Panel>

            {focusGroup && (
              <Panel variant="showcase" className="p-5 lg:sticky lg:top-4">
                <h2 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Membros do grupo</h2>
                {focusMembers.length ? (
                  <ul className="space-y-1">
                    {focusMembers.map((m, i) => (
                      <li key={m.email} className="flex items-center gap-2 border-b py-1.5 text-sm last:border-0" style={{ borderColor: "var(--line)" }}>
                        <span className="w-5 shrink-0 text-xs tabular-nums" style={{ color: "var(--muted)" }}>{i + 1}</span>
                        <Link href={withParams({ user: m.email, group: null })} className="flex-1 truncate hover:underline" style={{ color: "var(--ink)" }} title={m.email}>{m.email}</Link>
                        <span className="shrink-0 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{fmt(m.finalized)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum membro com finalizações.</p>
                )}
              </Panel>
            )}
          </div>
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
                    {report.byProject.map((r) => (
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
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto ainda.</p>
              )}
            </Panel>

            {/* Ranking: toggle Usuário / Grupo */}
            <Panel variant="showcase" className="p-5 lg:sticky lg:top-4">
              <div className="mb-1 flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Ranking</h2>
                <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: "var(--line)" }}>
                  <Link href={withParams({ by: "user" })} className="rounded-md px-2.5 py-1 text-xs font-medium" style={by === "user" ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}>Usuário</Link>
                  <Link href={withParams({ by: "group" })} className="rounded-md px-2.5 py-1 text-xs font-medium" style={by === "group" ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}>Grupo</Link>
                </div>
              </div>
              <p className="mb-4 text-xs" style={{ color: "var(--muted)" }}>Finalizados {periodNote} · clique para ver o detalhe</p>

              {by === "group" ? (
                <ul className="space-y-1">
                  {byGroupPeriod.map((g, i) => (
                    <li key={g.group} className="flex items-center gap-2 border-b py-1.5 text-sm last:border-0" style={{ borderColor: "var(--line)" }}>
                      <span className="w-5 shrink-0 text-xs tabular-nums" style={{ color: "var(--muted)" }}>{i + 1}</span>
                      {GROUP_NAMES.includes(g.group) ? (
                        <Link href={withParams({ group: g.group, user: null })} className="flex-1 truncate font-medium hover:underline" style={{ color: "var(--ink)" }}>{g.group}</Link>
                      ) : (
                        <span className="flex-1 truncate" style={{ color: "var(--muted)" }}>{g.group}</span>
                      )}
                      <span className="shrink-0 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{fmt(g.finalized)}</span>
                    </li>
                  ))}
                </ul>
              ) : byUserPeriod.length ? (
                <ul className="space-y-1">
                  {byUserPeriod.map((r, i) => (
                    <li key={r.email} className="flex items-center gap-2 border-b py-1.5 text-sm last:border-0" style={{ borderColor: "var(--line)" }}>
                      <span className="w-5 shrink-0 text-xs tabular-nums" style={{ color: "var(--muted)" }}>{i + 1}</span>
                      <Link href={withParams({ user: r.email, group: null })} className="flex-1 truncate hover:underline" style={{ color: "var(--ink)" }} title={r.email}>{r.email}</Link>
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
