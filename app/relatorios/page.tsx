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
          Finalizado = texto aprovado + 4 fotos aprovadas (ou 4+ fotos próprias). <strong>Importados</strong> = todos os produtos do projeto. <strong>Média/produto</strong> = tempo total ÷ nº (em média saiu um produto pronto a cada X). O crédito por usuário é de quem aprovou o texto e só conta a partir desta atualização — antes disso aparece como “(sem dono)”.
        </p>
      </div>

      {/* KPIs all-time (Truth inteira) */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label="Importados (total)" value={fmt(report.totalImported)} showcase />
        <StatTile label="Finalizados (total)" value={fmt(report.totalFinalized)} showcase accent />
        <StatTile label="% finalizado" value={`${totalPct}%`} showcase />
      </div>

      {/* Por projeto (all-time) */}
      <Panel variant="flat" className="mb-6 p-5">
        <h2 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por projeto</h2>
        {report.byProject.length ? (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                <tr>
                  <th className="pb-2">Projeto</th>
                  <th className="pb-2 text-right">Importados</th>
                  <th className="pb-2 text-right">Finalizados</th>
                  <th className="pb-2 text-right">%</th>
                  <th className="pb-2 text-right">Tempo total</th>
                  <th className="pb-2 text-right">Média/produto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]">
                {report.byProject.map((r) => (
                  <tr key={r.projectId ?? r.projectName}>
                    <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.projectName}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.imported)}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{r.pct}%</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.spanMs)}</td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.avgPerProductMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto ainda.</p>
        )}
      </Panel>

      {/* Produtividade no periodo */}
      <Panel variant="flat" className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Produtividade</h2>
          <div className="inline-flex rounded-lg border p-1" style={{ borderColor: "var(--line)" }}>
            {PERIODS.map((p) => (
              <Link
                key={p.key}
                href={periodQS(p.key)}
                className="rounded-md px-3 py-1 text-sm font-medium transition-colors"
                style={p.key === period.key ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}
              >
                {p.label}
              </Link>
            ))}
          </div>
        </div>

        <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
          Finalizados em <strong>{period.label.toLowerCase() === "tudo" ? "todo o período" : `${period.days} dias`}</strong> (toda a Truth):{" "}
          <strong style={{ color: "var(--ink)" }}>{fmt(periodFinalized.length)}</strong>
        </p>

        {focusUser ? (
          <>
            <div className="mb-3 flex items-center gap-2 text-sm">
              <span style={{ color: "var(--muted)" }}>Projetos de</span>
              <strong style={{ color: "var(--ink)" }}>{focusUser}</strong>
              <Link href={`?period=${period.key}`} className="text-xs underline" style={{ color: "var(--muted)" }}>
                ← ver todos
              </Link>
            </div>
            {focusByProject.length ? (
              <div className="overflow-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                    <tr>
                      <th className="pb-2">Projeto</th>
                      <th className="pb-2 text-right">Finalizados</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[color:var(--line)]">
                    {focusByProject.map((r) => (
                      <tr key={r.projectId ?? r.projectName}>
                        <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.projectName}</td>
                        <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto finalizado por este usuário no período.</p>
            )}
          </>
        ) : byUserPeriod.length ? (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                <tr>
                  <th className="pb-2">Usuário</th>
                  <th className="pb-2 text-right">Finalizados</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]">
                {byUserPeriod.map((r) => (
                  <tr key={r.email}>
                    <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>
                      <Link href={`?period=${period.key}&user=${encodeURIComponent(r.email)}`} className="hover:underline">
                        {r.email}
                      </Link>
                    </td>
                    <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto finalizado no período.</p>
        )}
      </Panel>
    </AppShell>
  );
}
