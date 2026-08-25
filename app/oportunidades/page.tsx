import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { MarketScanPanel, type MarketScanView } from "@/components/opportunities/MarketScanPanel";
import { CompetitivenessPanel, type VereditoGuardado } from "@/components/opportunities/CompetitivenessPanel";
import { SCAN_STUDY_TYPE } from "@/lib/opportunities/scan-constants";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function OpportunitiesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  // Interno com acesso ao projeto ve a bancada (getCurrentProject valida
  // dono/colaborador/admin). Cliente nao: a tela mostra custo de compra e margem.
  if (isCliente(user)) notFound();
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  // Varreduras de mercado: mesmo projeto, studyType proprio. Ficam num painel
  // separado porque nao tem a cadeia de evidencia do estudo de 30 (foto e perfil
  // confirmados) - misturar as duas na mesma tabela sugeriria um rigor que a
  // varredura nao tem.
  const scanRecords = await prisma.sourcingBatch.findMany({
    where: { projectId: project.id, studyType: SCAN_STUDY_TYPE },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: {
      id: true, name: true, createdAt: true, competitivenessJson: true,
      items: { select: { researchStatus: true, _count: { select: { comparables: true } } } }
    }
  });
  const scans: MarketScanView[] = scanRecords.map((scan) => ({
    id: scan.id,
    name: scan.name,
    createdAt: scan.createdAt.toISOString(),
    total: scan.items.length,
    pendentes: scan.items.filter((item) => item.researchStatus !== "done").length,
    comConcorrentes: scan.items.filter((item) => item._count.comparables > 0).length
  }));

  // Ultimo veredito gravado da rodada mais recente - quem abre a tela ve o que a
  // equipe ja calculou, sem refazer uma cotacao oficial por produto.
  let guardado: VereditoGuardado | null = null;
  try {
    guardado = scanRecords[0]?.competitivenessJson
      ? (JSON.parse(scanRecords[0].competitivenessJson) as VereditoGuardado)
      : null;
  } catch {
    guardado = null;
  }

  return (
    <AppShell role={user.role}>
      <header className="mb-6">
        <Kicker>OPORTUNIDADES · MERCADO LIVRE</Kicker>
        <h1 className="mt-1 font-serif text-3xl">Bancada de pesquisa auditável</h1>
        <p className="mt-1 max-w-3xl text-sm" style={{ color: "var(--muted)" }}>Importe a planilha de nome e custo, deixe o robô coletar os anúncios do Mercado Livre e veja se o seu preço cabe no mercado. Ausências e pendências permanecem visíveis.</p>
      </header>
      <MarketScanPanel scans={scans} isAdmin={isAdmin(user)} />
      {scans[0] && <div className="mt-6"><CompetitivenessPanel studyId={scans[0].id} guardado={guardado} /></div>}
    </AppShell>
  );
}
