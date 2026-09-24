import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { AuditLogPanel } from "@/components/AuditLogPanel";
import { BarcodePoolPanel } from "@/components/BarcodePoolPanel";
import { IntegrationsPanel } from "@/components/IntegrationsPanel";
import { Kicker } from "@/components/hud";
import { ResetProductsButton } from "@/components/settings/ResetProductsButton";
import { TeamsPanel } from "@/components/TeamsPanel";
import { Card, LinkButton } from "@/components/ui";
import { UsersPanel } from "@/components/UsersPanel";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getTeamsWithQuotaBlock } from "@/lib/quota-blocked";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";

export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const project = await getCurrentProject(user);
  // Consultas independentes de admin: em paralelo a pagina espera so a mais
  // lenta, em vez de somar seis idas e voltas ate o Supabase.
  const admin = isAdmin(user);
  const [users, auditLogs, teamRows, quotaBlockedTeamIds, barcodeAvailableCount, barcodeAssignedRows] = await Promise.all([
    admin
      ? prisma.user.findMany({
          orderBy: { createdAt: "asc" },
          select: { id: true, email: true, name: true, role: true, createdAt: true, teamId: true, _count: { select: { projects: true } } }
        })
      : [],
    admin ? prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 }) : [],
    admin
      ? prisma.team.findMany({
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, keyEnvVar: true, billingEmail: true, active: true, _count: { select: { members: true } } },
        })
      : [],
    admin ? getTeamsWithQuotaBlock() : new Set<string>(),
    admin ? prisma.barcodePoolCode.count({ where: { status: "available" } }) : 0,
    admin
      ? prisma.barcodePoolCode.findMany({
          where: { status: "assigned" },
          orderBy: { assignedAt: "desc" },
          select: {
            id: true,
            code: true,
            assignedProjectId: true,
            assignedProjectName: true,
            assignedProductSku: true,
            assignedByUserEmail: true,
            assignedAt: true
          }
        })
      : []
  ]);
  const teams = teamRows.map((t) => ({
    id: t.id, name: t.name, keyEnvVar: t.keyEnvVar, billingEmail: t.billingEmail, active: t.active,
    keyPresent: Boolean((process.env[t.keyEnvVar] || "").trim()), members: t._count.members,
    quotaBlocked: quotaBlockedTeamIds.has(t.id),
  }));

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>CONFIGURAÇÕES</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Configurações</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          {isCliente(user)
            ? "Preferências da sua conta. (O Bling e o Olist são configurados nas abas do menu.)"
            : "Conexão do Mercado Livre, times, usuários e trilha de auditoria. (O Bling é configurado na aba Bling do menu.)"}
        </p>
      </div>
      <div className="grid gap-6">
        {/* A credencial do Mercado Livre e unica da plataforma (mlCredential id "default"):
            conectar por aqui sobrescreve a conexao de todo mundo. Conta cliente nao ve o painel. */}
        {!isCliente(user) && <IntegrationsPanel />}
        {isAdmin(user) && <TeamsPanel teams={teams} />}
        {isAdmin(user) && (
          <UsersPanel
            users={users.map((row) => ({
              id: row.id,
              email: row.email,
              name: row.name,
              role: row.role,
              createdAt: row.createdAt.toISOString(),
              projects: row._count.projects,
              teamId: row.teamId,
            }))}
            currentUserId={user.id}
            teams={teams.map((t) => ({ id: t.id, name: t.name }))}
          />
        )}
        {isAdmin(user) && (
          <AuditLogPanel
            rows={auditLogs.map((row) => ({
              id: row.id,
              action: row.action,
              actorEmail: row.actorEmail,
              targetType: row.targetType,
              targetName: row.targetName,
              detail: row.detail,
              createdAt: row.createdAt.toISOString()
            }))}
          />
        )}
        {isAdmin(user) && (
          <BarcodePoolPanel
            availableCount={barcodeAvailableCount}
            assignedRows={barcodeAssignedRows.map((row) => ({
              id: row.id,
              code: row.code,
              projectId: row.assignedProjectId,
              projectName: row.assignedProjectName,
              productSku: row.assignedProductSku,
              userEmail: row.assignedByUserEmail,
              assignedAt: row.assignedAt ? row.assignedAt.toISOString() : ""
            }))}
          />
        )}
        {isAdmin(user) && (
          <Card className="p-5">
            <h2 className="mb-2 text-base font-semibold" style={{ color: "var(--ink)" }}>Uso do Codex</h2>
            <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
              Consumo de imagens por projeto e limites da assinatura.
            </p>
            <LinkButton href="/usage">Abrir relatório de uso</LinkButton>
          </Card>
        )}
        {isAdmin(user) && (
          <Card className="p-5">
            <h2 className="mb-2 text-base font-semibold" style={{ color: "var(--ink)" }}>Relatório de produtos</h2>
            <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
              Produtos finalizados (texto + fotos exigidas pelo projeto), por projeto e por usuário, com tempo e média.
            </p>
            <LinkButton href="/relatorios">Abrir relatório de produtos</LinkButton>
          </Card>
        )}
        {isAdmin(user) && project && (
          <Card className="p-5">
            <h2 className="mb-2 text-base font-semibold" style={{ color: "var(--ink)" }}>Zona de perigo</h2>
            <ResetProductsButton projectName={project.name} />
          </Card>
        )}
      </div>
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
