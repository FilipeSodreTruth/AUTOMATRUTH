import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker, Panel, StatTile } from "@/components/hud";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { buildProductReport, formatDuration, type ReportProduct } from "@/lib/product-report";

export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const pct = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0);

export default async function RelatoriosPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  // So os produtos "base" (variacoes contam junto do pai no fluxo; aqui medimos
  // finalizacao por registro que passa pela revisao de texto+foto).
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

  const report = buildProductReport(products);
  const finalizadoPct = pct(report.totalFinalized, report.totalProducts);

  return (
    <AppShell>
      <div className="mb-6">
        <Kicker>RELATÓRIO</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Relatório de produtos</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Finalizado = texto aprovado + 4 fotos aprovadas (ou 4+ fotos próprias). <strong>Tempo total</strong> = do 1º import à última finalização (inclui fila). <strong>Ritmo</strong> = cadência de saída (1 produto pronto a cada X); é o tempo total ÷ nº de produtos. <strong>Esteira/produto</strong> = vida média de 1 produto, de quando a descrição foi gerada até ele finalizar — como os produtos são feitos em paralelo, esse tempo é maior que o ritmo e não soma com o total. O crédito por usuário é de quem aprovou o texto e só conta a partir de agora — produtos aprovados antes desta atualização aparecem como “(sem dono)”.
        </p>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label="Produtos" value={fmt(report.totalProducts)} showcase />
        <StatTile label="Finalizados" value={fmt(report.totalFinalized)} showcase accent />
        <StatTile label="% finalizado" value={`${finalizadoPct}%`} showcase />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel variant="flat" className="p-5">
          <h2 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por projeto</h2>
          {report.byProject.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Projeto</th>
                    <th className="pb-2 text-right">Finalizados</th>
                    <th className="pb-2 text-right">Tempo total</th>
                    <th className="pb-2 text-right">Ritmo (1 a cada)</th>
                    <th className="pb-2 text-right">Esteira/produto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {report.byProject.map((r) => (
                    <tr key={r.projectId ?? r.projectName}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.projectName}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.spanMs)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.paceMs)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{formatDuration(r.avgPerProductMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto finalizado ainda.</p>
          )}
        </Panel>

        <Panel variant="flat" className="p-5">
          <h2 className="mb-4 text-base font-semibold" style={{ color: "var(--ink)" }}>Por usuário</h2>
          {report.byUser.length ? (
            <div className="overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Usuário</th>
                    <th className="pb-2 text-right">Finalizados</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {report.byUser.map((r) => (
                    <tr key={r.email}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{r.email}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--ink)" }}>{fmt(r.finalized)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum produto finalizado ainda.</p>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
