import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { prisma } from "@/lib/prisma";
import { getAssistantSpendReport } from "@/lib/assistant/spend-report";
import { AssistantSpendSection } from "@/components/usage/AssistantSpendSection";
import { getSessionUser, isAdmin } from "@/lib/session";
import { PaidImagesSection } from "@/components/usage/PaidImagesSection";
import { ClientAccountsSection } from "@/components/usage/ClientAccountsSection";
import { CodexUsageSection } from "@/components/usage/CodexUsageSection";
import { CodexImageWeeklySection } from "@/components/usage/CodexImageWeeklySection";
import { UsageTabs, type UsageTab } from "@/components/usage/UsageTabs";
import { LayoutSpendSection } from "@/components/usage/LayoutSpendSection";
import { RobotErrorsSection } from "@/components/usage/RobotErrorsSection";
import { loadRobotErrorRows } from "@/lib/robot-error-rows";
import { getAccountUsage } from "@/lib/client-account-db";
import { buildClientReportRow, type ClientReportRow } from "@/lib/client-report";
import type { PaidBucket, PaidGroupBy } from "@/lib/paid-image-report";
import { buildCodexUsageRows, buildDailyVolume, buildCodexWeeklyOperatorSpend } from "@/lib/codex-usage-report";
import { buildLayoutResumo } from "@/lib/codex-layout-report";

export const dynamic = "force-dynamic";

// Pagina de ADMIN (redirect logo abaixo), entao nada aqui filtra por dono: quem
// chega ve tudo. Duas abas (UsageTabs): "Custo de IA" (PaidImagesSection + o
// bloco de JANELA do Codex, que mede TETO de uso da assinatura, nao R$ - um
// operador quase fechou 100% da janela semanal num unico dia, 2026-09-03) e
// "Clientes" (relatorio comercial por conta, separado - 2026-09-04) porque
// misturado com o Codex na mesma pagina dava a impressao de fazer parte dele.
export default async function UsagePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; period?: string; bucket?: string; tab?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  const sp = await searchParams;
  const tab: UsageTab = sp.tab === "assistentes" ? "assistentes" : sp.tab === "clientes" ? "clientes" : sp.tab === "layout" ? "layout" : sp.tab === "erros" ? "erros" : "custo";
  const rate = Number(process.env.BRL_PER_USD || 5.5);
  if (tab === "erros") {
    const dias = 7;
    const rows = await loadRobotErrorRows(dias);
    return <AppShell role={user.role}><div className="mb-6"><Kicker>ROBÔ DE IMAGENS</Kicker><h1 className="mt-1 font-serif text-3xl" style={{color:"var(--ink)"}}>Uso e gasto</h1></div><UsageTabs active={tab}/><RobotErrorsSection rows={rows} dias={dias}/></AppShell>;
  }
  if (tab === "assistentes") {
    const report = await getAssistantSpendReport();
    return <AppShell role={user.role}><div className="mb-6"><Kicker>ASSISTENTES</Kicker><h1 className="mt-1 font-serif text-3xl" style={{color:"var(--ink)"}}>Uso e gasto</h1></div><UsageTabs active={tab}/><AssistantSpendSection initialReport={report}/></AppShell>;
  }


  // Aba "Layout Nuvemshop": consumo do agente de layout, que e outro projeto
  // (robo-de-fotos-truthcommerce) e so divide a assinatura do Codex com a gente.
  // Le so as duas ultimas semanas - buildLayoutResumo fica com a vigente, e a
  // anterior entra so pra cobrir a virada da janela.
  if (tab === "layout") {
    const linhas = await prisma.codexLayoutSpend.findMany({
      where: { semanaInicio: { gte: new Date(Date.now() - 14 * 86400000) } },
      orderBy: { tokensTotal: "desc" },
      select: {
        maquina: true, usuario: true, conta: true, loja: true,
        semanaInicio: true, semanaResetaEm: true, usadoPercent: true, janelaEstimada: true,
        tokensTotal: true, sessoes: true, turnos: true, inchadas: true, updatedAt: true,
      },
    });

    return (
      <AppShell role={user.role}>
        <div className="mb-6">
          <Kicker>LAYOUT NUVEMSHOP</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Uso e gasto</h1>
        </div>
        <UsageTabs active={tab} />
        <LayoutSpendSection resumo={buildLayoutResumo(linhas)} />
      </AppShell>
    );
  }

  if (tab === "clientes") {
    const clientAccounts = await prisma.clientAccount.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, users: { select: { id: true } } },
    });

    // Custo e receita sao ACUMULADOS (vida toda da conta), de proposito: comparar
    // custo de 7 dias com a receita de um pacote anual daria margem fantasiosa.
    const clientRows: ClientReportRow[] = (
      await Promise.all(
        clientAccounts.map(async (account) => {
          const ownerIds = account.users.map((u) => u.id);
          const [accountUsage, cost, revenue] = await Promise.all([
            getAccountUsage(account.id),
            ownerIds.length
              ? prisma.paidImageLog.aggregate({ _sum: { costUsd: true }, where: { userId: { in: ownerIds } } })
              : Promise.resolve({ _sum: { costUsd: null as number | null } }),
            prisma.creditGrant.aggregate({ _sum: { amountBrl: true }, where: { clientAccountId: account.id } }),
          ]);
          if (!accountUsage) return null;
          return buildClientReportRow({
            usage: accountUsage,
            costUsd: cost._sum.costUsd ?? 0,
            revenueBrl: revenue._sum.amountBrl ?? 0,
            brlPerUsd: rate,
          });
        })
      )
    )
      .filter((row): row is ClientReportRow => row !== null)
      .sort((a, b) => b.revenueBrl - a.revenueBrl);

    return (
      <AppShell role={user.role}>
        <div className="mb-6">
          <Kicker>COMERCIAL</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Uso e gasto</h1>
        </div>
        <UsageTabs active={tab} />
        <ClientAccountsSection rows={clientRows} rate={rate} />
      </AppShell>
    );
  }

  const view: PaidGroupBy = sp.view === "user" ? "user" : sp.view === "project" ? "project" : "team";
  const period: number | null = sp.period === "7" ? 7 : sp.period === "all" ? null : 30;
  const bucket: PaidBucket = sp.bucket === "week" ? "week" : sp.bucket === "month" ? "month" : "day";

  const paidWhere = period ? { createdAt: { gte: new Date(Date.now() - period * 86400000) } } : {};

  const [paidLogs, ultima, codexUsages, codexImageUsage] = await Promise.all([
    prisma.paidImageLog.findMany({
      where: paidWhere,
      select: {
        teamId: true, teamName: true, userId: true, userEmail: true,
        projectId: true, projectName: true, productReviewId: true,
        createdAt: true, costUsd: true,
      },
    }),
    // Sem filtro de periodo: a linha de status responde "esta rodando AGORA?", e
    // um periodo curto sem geracao faria parecer que nunca rodou.
    prisma.paidImageLog.findFirst({
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, projectName: true, teamName: true, slot: true },
    }),
    prisma.codexUsage.findMany({
      orderBy: { primaryPercent: "desc" },
      select: {
        id: true,
        planType: true,
        primaryPercent: true,
        primaryWindowMin: true,
        primaryResetsAt: true,
        secondaryPercent: true,
        secondaryWindowMin: true,
        secondaryResetsAt: true,
        updatedAt: true,
      },
    }),
    // Ledger append-only: uma entrada por foto, com operador do token assinado
    // e snapshot semanal da conta observado naquela geração.
    prisma.codexImageUsage.findMany({
      where: { createdAt: { gte: new Date(Date.now() - 14 * 86400000) } },
      select: {
        operatorUserId: true,
        generatedImage: true,
        createdAt: true,
        tokensTotal: true,
        codexAccountEmail: true,
        weeklyUsedPercent: true,
        weeklyWindowMin: true,
        weeklyResetsAt: true,
      },
    }),
  ]);

  const codexRows = buildCodexUsageRows(codexUsages);
  const desde7d = new Date(Date.now() - 7 * 86400000);
  const robotRows7d = codexImageUsage.filter((r) => r.createdAt >= desde7d);
  const dailyVolume = buildDailyVolume(robotRows7d.map((r) => ({
    updatedAt: r.createdAt,
    tokensTotal: r.tokensTotal,
    generatedImage: r.generatedImage,
  })));
  const operatorIds = [...new Set(codexImageUsage.map((r) => r.operatorUserId).filter((id): id is string => Boolean(id)))];
  const operators = operatorIds.length
    ? await prisma.user.findMany({ where: { id: { in: operatorIds } }, select: { id: true, name: true, email: true } })
    : [];
  const operatorMap = new Map(operators.map((o) => [o.id, { name: o.name, email: o.email }]));
  const weeklySpend = buildCodexWeeklyOperatorSpend(codexImageUsage, operatorMap);

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>CUSTO DE IA</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Uso e gasto</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Quanto as imagens pagas da OpenAI custaram, por time, usuário, projeto e período — e a janela
          de uso da assinatura do Codex. Relatório comercial por conta cliente na aba "Clientes".
        </p>
      </div>
      <UsageTabs active={tab} />

      <PaidImagesSection
        logs={paidLogs}
        ultima={ultima}
        view={view}
        period={period}
        bucket={bucket}
        rate={rate}
      />

      <CodexUsageSection rows={codexRows} dailyVolume={dailyVolume} />

      <CodexImageWeeklySection resumo={weeklySpend} />
    </AppShell>
  );
}
